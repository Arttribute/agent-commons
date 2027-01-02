import { operate, previewAction, type LocationBox, type ScreenAction, type ScreenReply } from "./screen-surface.ts";

export const destinations = {
  library: "/library", agents: "/studio/agents", createAgent: "/studio/agents/create",
  tools: "/studio/customize/tools", tasks: "/studio/tasks", projects: "/projects", knowledge: "/knowledge",
  spaces: "/spaces", skills: "/studio/customize/skills", apps: "/studio/customize/apps",
  settings: "/settings", usage: "/usage", developers: "/developers",
};
const paths = new Set(Object.values(destinations));
const details = { agent: "/studio/agents/", artifact: "/library/", project: "/projects/" };
export const validId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
export function routeFor({ destination: name, id }: ScreenAction) {
  if (!name) return;
  if (Object.hasOwn(destinations, name)) return destinations[name as keyof typeof destinations];
  if (!Object.hasOwn(details, name) || !id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
  if (name !== "agent" && !validId(id)) return;
  return details[name as keyof typeof details] + id;
}

export function allowed(path: string) {
  return paths.has(path) || /^\/(?:studio\/(?:agents|skills|tools|tasks|customize\/skills)|library|projects|spaces)\/[a-zA-Z0-9_-]{1,128}$/.test(path);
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
  const pageTitle = (heading || doc.title || pathname).slice(0,140);
  const itemId = pathname.split("/")[2];
  if (pathname.startsWith("/library/") && validId(itemId))
    return { pathname, pageTitle, routeName: "Library preview", activeLibraryItemId: itemId, ...viewer?.context };
  return { pathname, pageTitle, routeName: pathname.split("/").filter(Boolean).at(-1) };
}

export const delay = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));
const failure = (message: string) => ({ ok: false, message });

// Verify that React actually loaded the Library viewer for the requested
// file. An HTTP 200 can also be a redirect, sign-in page or error shell.
export async function waitForPage(frame: () => HTMLIFrameElement | null, path: string, current: () => boolean) {
  const end = Date.now() + 18500;
  while (Date.now() < end && current()) {
    const doc = frameDocument(frame());
    if (doc?.location.pathname === path && doc.readyState !== "loading") {
      const viewer = doc.defaultView?.commonsViewer;
      if (path.startsWith("/library/") ? !!viewer?.context.activeLibraryItemId :
        doc.querySelector("main h1,main button,main [role=tab],main a[href],h1,[data-commons-ready]")) {
        await delay(340);
        if (current() && frameDocument(frame()) === doc && doc.location.pathname === path) return doc;
      }
    }
    await delay(125);
  }
}

export async function interact(doc: Document, input: ScreenAction, mark: (box: LocationBox) => void, current: () => boolean): Promise<ScreenReply> {
  const context = screenContext(doc);
  const page = String(context.pageTitle).slice(0,140);
  const preview = doc.querySelector<HTMLIFrameElement>("[data-commons-preview] iframe[srcdoc]");
  const app = preview && preview.getBoundingClientRect().width ? preview : null;
  const inspect = { action: "inspect" } as const;
  const snapshot = async () => {
    const ui = operate(doc, inspect, false, false).controls ?? [];
    const embedded = app ? (await previewAction(app, inspect, false)).controls ?? [] : [];
    return [...new Set([...embedded, ...ui])].slice(0,55);
  };
  if (input.action === "inspect" || input.action === "open" || input.action === "back")
    return { ok: true, message: input.action === "inspect" ? "Inspecting the current page." : "Opened alongside this chat.", page, controls: await snapshot() };
  if (input.action === "scroll") {
    if (app) {
      const result = await previewAction(app, input, false);
      if (result.ok) return { ...result, page };
    }
    return { ...operate(doc, input, false, false), page };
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
  return { ok: true, message: result.message, page, controls: current() ? await snapshot() : [] };
}
