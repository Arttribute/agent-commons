"use client";

import { useCallback, createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronsDownUp, ChevronsUpDown, Loader2, MousePointer2, X } from "lucide-react";
import { changedCanvas, createdAnnotation } from "@/lib/chat-controls";
import { cn } from "@/lib/utils";
import { allowed, frameDocument, interact, pageMatches, routeFor, screenContext, validId, waitForPage } from "@/lib/commons-screen";
import type { LocationBox, ScreenAction, ScreenReply } from "@/lib/screen-surface";

type Request = { requestId: string; sessionId: string; agentId: string; action: ScreenAction };
type Screen = {
  onDraft: (listener: (text: string) => void) => () => void;
  openDesign: (id:string) => void;
  active: boolean;
  request: (value: unknown, agent: { id: string; name?: string }, session: string, signal?: AbortSignal) => void;
  context: (fallback?: Record<string, unknown>) => Record<string, unknown>;
  refresh: (calls?: Parameters<typeof changedCanvas>[0]) => void;
  handoff: (sessionId: string) => void;
};
const Workspace = createContext<Screen | null>(null);
export const useChatScreen = () => useContext(Workspace);
type Page = { path: string; token: number };
let transfer: { session: string; path: string; expires: number } | undefined;

export function ChatWorkspace({ children, sessionId, scope }: { children: ReactNode; sessionId?: string; scope?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const history = useRef<string[]>([]);
  const lastPath = useRef("");
  const queue = useRef(Promise.resolve());
  const received = useRef(new Set<string>());
  const hide = useRef<number>(undefined);
  const [page, setPage] = useState<Page>();
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState("");
  const [compact, setCompact] = useState(false);
  const [marker, setMarker] = useState<{ box: LocationBox; name: string }>();
  const onDraft = useCallback<Screen["onDraft"]>((listener) => {
    const pane = frame.current;
    if (!pane) return () => {};
    const draft = (event: Event) => {
      const text = (event as CustomEvent).detail;
      const doc = frameDocument(pane);
      if (event.target !== pane || typeof text !== "string" || !text.trim() ||
          text.length > 4000 || !doc?.location.pathname.startsWith("/library/") ||
          !doc.defaultView?.commonsViewer) return;
      // The open viewer can suggest a draft. Only the person in chat sends it.
      listener(text.trim());
      setCompact(true);
    };
    pane.addEventListener("commons:canvas-draft", draft);
    return () => pane.removeEventListener("commons:canvas-draft", draft);
  }, [page?.token]);
  const close = useCallback(() => {
    ++generation.current;
    history.current = [];
    setMarker(undefined);
    setPage(undefined);
    setProblem("");
    setCompact(false);
  }, []);

  const open = useCallback(async (path: string, previous = false) => {
    const token = ++generation.current;
    const before = frameDocument(frame.current)?.location.pathname;
    if (!previous && before && path !== before) history.current.push(before);
    setTitle("");
    setProblem("");
    setCompact(false);
    setMarker(undefined);
    lastPath.current = path;
    setPage({ path, token });
    const active = () => mounted.current && generation.current === token;
    const doc = await waitForPage(() => frame.current, path, active);
    if (active() && doc) {
      lastPath.current = doc.location.pathname;
      setTitle(String(screenContext(doc).pageTitle));
    }
    else if (active()) setProblem("Couldn’t verify this page. You can retry or go back to chat.");
    return doc;
  }, []);
  useEffect(() => {
    mounted.current = true;
    close();
    if (sessionId && transfer?.session === sessionId && transfer.expires > Date.now() && allowed(transfer.path))
      void open(transfer.path);
    return () => {
      mounted.current = false;
      ++generation.current;
      window.clearTimeout(hide.current);
    };
  }, [sessionId, scope, open, close]);

  useEffect(() => {
    if (!marker) return;
    const clear = () => setMarker(undefined);
    const doc = frameDocument(frame.current);
    window.addEventListener("resize", clear);
    doc?.addEventListener("scroll", clear, true);
    return () => {
      window.removeEventListener("resize", clear);
      doc?.removeEventListener("scroll", clear, true);
    };
  }, [marker]);
  useEffect(() => {
    if (!page || !title) return;
    const timer = window.setInterval(() => {
      const doc = frameDocument(frame.current);
      if (!doc) return;
      const next = String(screenContext(doc).pageTitle);
      if (next && next !== title) setTitle(next);
      if (doc.location.pathname !== lastPath.current) {
        history.current.push(lastPath.current);
        lastPath.current = doc.location.pathname;
        setMarker(undefined);
      }
    }, 750);
    return () => window.clearInterval(timer);
  }, [page, title]);
  const request = useCallback<Screen["request"]>((value, agent, session, signal) => {
    const req = value as Request;
    if (!req || !req.action || !validId(req.requestId) || !validId(req.sessionId) || agent.id !== req.agentId ||
        (session && session !== req.sessionId) || received.current.has(req.requestId) || signal?.aborted) return;
    received.current.add(req.requestId);
    const started = Date.now();
    const live = () => mounted.current && !signal?.aborted && Date.now() - started < 24500 && !document.hidden;
    async function perform(): Promise<ScreenReply> {
      if (!live()) return { ok: false, message: "Chat is no longer visible." };
      const action = req.action;
      if (action.action === "close" || action.action === "open" && action.destination === "chat") {
        close();
        return { ok: true, message: "Back in chat." };
      }
      let doc = frameDocument(frame.current);
      if (action.action === "open" || action.action === "back") {
        const path = action.action === "back" ? history.current.pop() : routeFor(action);
        if (!path) return { ok: false, message: "Choose a supported page or close to return to chat." };
        if (!doc || !pageMatches(path, doc.location.pathname)) doc = await open(path, action.action === "back");
      } else if (!frame.current && allowed(location.pathname)) doc = document;
      if (!doc || !live()) return { ok: false, message: "Could not confirm the page. Open it first or check access." };
      const token = generation.current;
      const chosen = doc;
      const path = chosen.location.pathname;
      const current = () => live() && generation.current === token &&
        (chosen === document || frameDocument(frame.current) === chosen) && chosen.location.pathname === path;
      return interact(chosen, action, box => {
        if (!current()) return;
        const offset = chosen === document ? undefined : frame.current?.getBoundingClientRect();
        setMarker({ box: { ...box, x: box.x+(offset?.left || 0), y: box.y+(offset?.top || 0) },
          name: agent.name?.slice(0,32) || "Agent" });
        window.clearTimeout(hide.current);
        hide.current = window.setTimeout(() => setMarker(undefined), action.action === "highlight" ? 8200 : 3500);
      }, current);
    }
    queue.current = queue.current.then(async () => {
      const receipt = await perform().catch(() => ({ ok: false, message: "The page changed. Inspect again." }));
      await fetch(`/api/agents/${encodeURIComponent(agent.id)}/screen-receipt`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: req.sessionId, requestId: req.requestId, receipt }),
      });
    }).catch(() => { if (mounted.current) setProblem("Couldn’t send the result to the agent."); });
  }, [close, open]);

  const context = useCallback<Screen["context"]>((fallback) => {
    const doc = frameDocument(frame.current);
    const active = frame.current ? doc ? screenContext(doc) : { routeName: "Opening page" } : fallback;
    return { ...active, screenActions: true };
  }, []);
  const handoff = useCallback((session: string) => {
    const path = frameDocument(frame.current)?.location.pathname;
    if (path && session) transfer = { session, path, expires: Date.now()+15000 };
  }, []);
  const refresh = useCallback<Screen["refresh"]>(calls => {
    if (changedCanvas(calls)) frameDocument(frame.current)?.defaultView?.commonsViewer?.update(createdAnnotation(calls));
  }, []);
  return <Workspace.Provider value={{ active: !!page, onDraft, request, context, refresh, handoff, openDesign: (id) => { if (validId(id)) void open("/library/"+id); } }}>
    <div className={page ? "fixed inset-0 z-50 grid min-h-0 bg-page md:grid-cols-[minmax(0,1fr)_clamp(22rem,33vw,31rem)] md:grid-rows-1" : "contents"}
      data-workspace={page ? "active" : undefined}>
      {page && <section aria-label="Page alongside chat" className={cn("relative flex min-h-0 min-w-0 flex-col bg-background", compact ? "h-[31dvh]" : "h-[55dvh]", "md:h-full")}>
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2">
          {!!history.current.length && <button type="button" aria-label="Previous page" className="rounded-md p-2 hover:bg-muted" onClick={() => void open(history.current.pop()!, true)}><ArrowLeft className="size-4" /></button>}
          <span className="min-w-0 flex-1 truncate px-2 text-sm font-medium">{title || (problem ? "Page unavailable" : "Opening…")}</span>
          {!title && !problem && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          <button type="button" className="rounded-md p-2 hover:bg-muted md:hidden" aria-label={compact ? "Expand page" : "Expand chat"} onClick={() => { setMarker(undefined); setCompact(!compact); }}>
            {compact ? <ChevronsUpDown className="size-4" /> : <ChevronsDownUp className="size-4" />}
          </button>
          <button type="button" aria-label="Close page and return to chat" title="Back to chat" onClick={close}
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" />Back to chat</button>
        </div>
        {problem && <div role="alert" className="flex items-center gap-2 p-3 text-sm">{problem}<button type="button" onClick={() => void open(page.path)} className="underline">Retry</button></div>}
        <iframe key={page.token} ref={frame} src={page.path} data-commons-pane="true" title="Agent Commons workspace"
          allow="camera 'none'; microphone 'none'" className="min-h-0 w-full flex-1 border-none" />
      </section>}
      <div key="chat" className={cn(page ? "relative flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-border bg-page md:h-full md:border-l md:border-t-0" : "contents",
        page && (compact ? "h-[69dvh]" : "h-[45dvh]"))}>{children}</div>
    </div>
    {marker && <Pointer {...marker} />}
  </Workspace.Provider>;
}

function Pointer({ box, name }: { box: LocationBox; name: string }) {
  const x = Math.max(4, Math.min(window.innerWidth-156, box.x + box.width*0.63));
  const y = Math.max(4, Math.min(window.innerHeight-46, box.y + box.height*0.65));
  return <div aria-hidden className="pointer-events-none fixed inset-0 z-[90] overflow-hidden">
    <div className="absolute rounded-md bg-indigo-500/10 ring-2 ring-indigo-500 motion-safe:transition-all motion-safe:duration-300"
      style={{ left: box.x-3, top: box.y-3, width: box.width+6, height: box.height+6 }} />
    <div className="absolute left-0 top-0 motion-safe:transition-transform motion-safe:duration-300 motion-safe:animate-in motion-safe:slide-in-from-bottom-8" style={{ transform: `translate(${x}px,${y}px)` }}>
      <MousePointer2 className="size-6 fill-indigo-600 text-white drop-shadow" strokeWidth={1.6} />
      <span className="-mt-1 ml-4 block max-w-32 truncate rounded-full rounded-tl-sm bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm">{name}</span>
    </div>
  </div>;
}
