import { operate, previewAction, type LocationBox, type ScreenAction, type ScreenReply } from "./screen-surface.ts";

export const destinations = {
  library: "/library", agents: "/studio/agents", createAgent: "/studio/agents/create",
  tools: "/studio/customize/tools", tasks: "/studio/tasks", projects: "/projects", knowledge: "/knowledge",
  spaces: "/spaces", skills: "/studio/customize/skills", apps: "/studio/customize/apps",
  settings: "/settings", usage: "/usage", developers: "/developers",
};
const paths = new Set(Object.values(destinations));
const pageNames: Record<string,string> = {
  [destinations.tools]: "Tools", [destinations.skills]: "Skills", [destinations.apps]: "Apps",
  [destinations.createAgent]: "New agent", [destinations.settings]: "Settings", [destinations.developers]: "Developers",
};
const details = { app: "/apps/", agent: "/studio/agents/", artifact: "/library/", project: "/projects/" };
export const validId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
export function routeFor({ destination: name, id }: ScreenAction) {
  if (!name) return;
  if (Object.hasOwn(destinations, name)) return destinations[name as keyof typeof destinations];
  if (!Object.hasOwn(details, name) || !id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
  if (name !== "agent" && name !== "app" && !validId(id)) return;
  return details[name as keyof typeof details] + id;
}

export function allowed(path: string) {
  return paths.has(path) || /^\/(?:studio\/(?:agents|skills|tools|tasks|customize\/skills)|library|projects|spaces|apps)\/[a-zA-Z0-9_-]{1,128}$/.test(path);
}

export type ViewerBridge = {
  context: Record<string, unknown>;
  update: (id?: string) => void;
};
declare global {
  interface Window { commonsViewer?: ViewerBridge }
}

export function insideWorkspace() {
  try { return window.frameElement?.getAttribute("data-commons-pane") === "true"; } catch { return false; }
}

export function frameDocument(frame: HTMLIFrameElement | null) {
  try {
    const doc = frame?.contentDocument;
    if (doc && doc.location.origin === window.location.origin && allowed(doc.location.pathname)) return doc;
  } catch { /* External and signed-out pages have no screen access. */ }
}

export function screenContext(doc: Document) {
  const pathname = doc.location.pathname;
  const viewer = doc.defaultView?.commonsViewer;
  const heading = doc.querySelector("main h1, h1")?.textContent?.trim();
  const pageTitle = (pageNames[pathname] || heading || doc.title || pathname).slice(0,140);
  const itemId = pathname.split("/")[2];
  if (pathname.startsWith("/library/") && validId(itemId))
    return { pathname, pageTitle, routeName: "Library preview", activeLibraryItemId: itemId, ...viewer?.context };
  return { pathname, pageTitle, routeName: pathname.split("/").filter(Boolean).at(-1) };
}

export const delay = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));
const failure = (message: string) => ({ ok: false, message });

// On wide screens the Agents index automatically selects the current
// Copilot. No other redirect may satisfy an open request.
export function pageMatches(path: string, actual: string) {
  return path === actual || (path === destinations.agents && /^\/studio\/agents\/[a-zA-Z0-9_-]+$/.test(actual)
    && actual !== destinations.createAgent);
}

// Verify that React actually loaded the Library viewer for the requested
// file. An HTTP 200 can also be a redirect, sign-in page or error shell.
export async function waitForPage(frame: () => HTMLIFrameElement | null, path: string, current: () => boolean) {
  const end = Date.now() + 18500;
  while (Date.now() < end && current()) {
    const doc = frameDocument(frame());
    if (doc && pageMatches(path, doc.location.pathname) && doc.readyState !== "loading") {
      const viewer = doc.defaultView?.commonsViewer;
      if (path.startsWith("/library/") ? viewer?.context.activeLibraryItemId === path.split("/")[2] :
        doc.querySelector("main h1,main button,main [role=tab],main a[href],h1,h2,[data-commons-ready]")) {
        await delay(340);
        if (current() && frameDocument(frame()) === doc && pageMatches(path, doc.location.pathname)) return doc;
      }
    }
    await delay(125);
  }
}

export async function interact(doc: Document, input: ScreenAction, mark: (box: LocationBox) => void, current: () => boolean): Promise<ScreenReply> {
  const context = screenContext(doc);
  const page = String(context.pageTitle).slice(0,140);
  const inspectPage = ["inspect", "open", "back"].includes(input.action);
  if (inspectPage && context.pathname.startsWith("/apps/")) {
    // The app runs behind a dedicated, isolated relay. Never reach into its
    // DOM or simulate confirmation. Its approved records have separate tools.
    const frame = doc.querySelector<HTMLIFrameElement>('iframe[data-commons-surface="page"]');
    if (!frame) return failure("The custom app is not available. Check whether it is still enabled.");
    const end = Date.now() + 3500;
    while (!frame.dataset.commonsReady && current() && frame.isConnected && Date.now() < end) await delay(120);
    if (!current() || !frame.isConnected) return failure("The app changed before opening.");
    const message = frame.dataset.commonsReady ? "The custom app is open and responding." : "The app page opened but the app has not confirmed readiness.";
    return { ok: true, page, message: message + " Use the app’s authorized record tools for its data.",
      controls: operate(doc, { action: "inspect" }, false, false).controls };
  }
  const inline = () => doc.querySelector<HTMLIFrameElement>("[data-commons-preview] iframe[srcdoc]");
  const activePreview = async () => {
    const until = Date.now() + 1900;
    while (doc.querySelector('[data-commons-preview="html"]') && !inline()?.getBoundingClientRect().width &&
      Date.now() < until && current()) await delay(100);
    const preview = inline();
    return preview && preview.getBoundingClientRect().width ? preview : null;
  };
  const inspect = { action: "inspect" } as const;
  const snapshot = async () => {
    // Switching between source and preview replaces the iframe. Inspect the
    // new view instead of asking a detached app to report the result.
    const visible = await activePreview();
    const ui = operate(doc, inspect, false, false).controls ?? [];
    const embedded = visible && current() ? await previewAction(visible, inspect, false) : undefined;
    const controls = [...new Set([...(embedded?.controls ?? []), ...ui])].slice(0,55);
    return { controls, responsive: embedded?.ok };
  };
  if (inspectPage) {
    const { controls, responsive } = await snapshot();
    if (!current()) return failure("The page changed.");
    let message = input.action === "inspect" ? "Inspecting the current page." : "Opened alongside this chat.";
    if (doc.querySelector("[data-commons-preview-error]"))
      message = "Library item open, but its preview is unavailable. Inspect the source before attempting to interact.";
    else if (responsive) message = "The app preview is open and responding. Verify individual actions.";
    else if (doc.querySelector("[data-commons-preview]"))
      message = "Library item open. The embedded app did not confirm readiness. Inspect again or check the source.";
    return { ok: true, message, page, controls };
  }
  const app = await activePreview();
  if (!current()) return failure("The page changed.");
  if (input.action === "scroll") {
    if (app) {
      const result = await previewAction(app, input, false);
      if (result.ok) return { ...result, page };
    }
    return { ...operate(doc, input, false, false), page };
  }
  if (input.action === "point" || input.action === "highlight") {
    const number = /^(?:line\s*[:#]?\s*|l|#)?(\d{1,6})$/i.exec(input.target?.trim() ?? "")?.[1];
    const sheet = number && doc.querySelector("[data-code-lines]");
    if (sheet && !sheet.querySelector(`[data-line="${number}"]`)) {
      sheet.dispatchEvent(new CustomEvent("commons:reveal-line", { detail: Number(number) }));
      await delay(100);
      if (!current()) return failure("The page changed.");
    }
  }
  const found = app ? await previewAction(app, input, false) : undefined;
  const target = found?.box ? found : operate(doc, input, false, false);
  if (!target.box || !current()) return failure(target.ok ? "No longer visible." : target.message);
  mark(target.box);
  if (input.action === "point" || input.action === "highlight") return { ok: true, message: target.message, page };
  await delay(matchMedia("(prefers-reduced-motion: reduce)").matches ? 40 : 450);
  if (!current()) return failure("The page changed.");
  const result = found?.box && app ? await previewAction(app, input, true) : operate(doc, input, true, false);
  if (!result.ok) return failure(result.message);
  await delay(360);
  return { ok: true, message: result.message, page, controls: current() ? (await snapshot()).controls : [] };
}
