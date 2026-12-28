"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Check,
  Clock3,
  Loader2,
  MessageSquarePlus,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import type { CommonAgent } from "@/types/agent";
import { useDeveloperCopilot } from "@/stores/developer-copilot-store";
import { AgentProvider, useAgentContext } from "@/context/AgentContext";
import { useAuth } from "@/context/AuthContext";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { localConversationToSession } from "@/lib/local-agent-adapter";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import SessionInterface from "@/components/sessions/session-interface";
import SessionsList from "@/components/sessions/sessions-list";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { normalizeSessionHistory } from "@/lib/session-history";
import {
  COMMONS_COPILOT_OPEN_EVENT,
  COMMONS_COPILOT_PROMPT_EVENT,
  CREATE_UI_PLUGIN_HASH,
  CREATE_UI_PLUGIN_INTENT_ID,
  CREATE_UI_PLUGIN_PROMPT,
  takePendingCommonsCopilotPrompt,
  type CommonsCopilotPromptDetail,
} from "@/lib/commons-copilot-events";
import { CopilotChangeList, type CopilotChange } from "./copilot-change-list";

type CopilotAgent = {
  agentId: string;
  name: string;
  avatar?: string | null;
  greeting?: string;
  conversationStarters?: CommonAgent["conversationStarters"];
  copilotAccessMode?: "full" | "scoped" | "confirm" | null;
  copilotScopes?: string[];
  [key: string]: any;
};

const SCOPES = [
  ["workflows", "Workflows"],
  ["agents", "Agents"],
  ["tools", "Tools"],
  ["skills", "Skills"],
  ["tasks", "Scheduled tasks"],
] as const;

const PANEL_WIDTH_KEY = "copilot-panel-width";
const PANEL_MIN_WIDTH = 320;
const PANEL_MAX_WIDTH = 560;
const PANEL_DEFAULT_WIDTH = 360;

function clampPanelWidth(value: number) {
  if (!Number.isFinite(value)) return PANEL_DEFAULT_WIDTH;
  return Math.min(
    PANEL_MAX_WIDTH,
    Math.max(PANEL_MIN_WIDTH, Math.round(value))
  );
}

export function FloatingCommonsCopilot() {
  return (
    <AgentProvider>
      <TooltipProvider delayDuration={250}>
        <FloatingCommonsCopilotInner />
      </TooltipProvider>
    </AgentProvider>
  );
}

function FloatingCommonsCopilotInner() {
  const pathname = usePathname();
  const { authenticated, ready, authState } = useAuth();
  const { mode: workspaceMode } = useWorkspaceMode();
  const isLocal = workspaceMode === "private-local";
  const isDevelopers = /^\/developers(\/|$)/.test(pathname);
  const {
    messages,
    activateSession,
    getSessionMessages,
    setSessionHistory,
    setInputText,
  } = useAgentContext();
  const [copilot, setCopilot] = useState<CopilotAgent | null>(null);
  const developerPage = useDeveloperCopilot((state) =>
    isDevelopers && state.page?.pathname === pathname ? state.page : null,
  );
  // Keep the account's Copilot and its conversation intact when the page changes.
  const chatAgent = useMemo(
    () => copilot && developerPage ? { ...copilot, ...developerPage.welcome } : copilot,
    [copilot, developerPage],
  );
  const [copilotLoading, setCopilotLoading] = useState(true);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "sessions" | "settings">("chat");
  const [sessionId, setSessionId] = useState("");
  const [sessions, setSessions] = useState<any[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [changes, setChanges] = useState<CopilotChange[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [mode, setMode] = useState<"full" | "scoped" | "confirm">("confirm");
  const [scopes, setScopes] = useState<string[]>([]);
  const [externalPrompt, setExternalPrompt] = useState<{
    id: string;
    text: string;
    mode?: "send" | "draft";
    attachment?: CommonsCopilotPromptDetail["attachment"];
  } | null>(null);
  const [uiContext, setUiContext] = useState<Record<string, unknown>>({});
  const [panelWidth, setPanelWidth] = useState(PANEL_DEFAULT_WIDTH);
  const recentExternalIntentRef = useRef<{
    intentId: string;
    openedAt: number;
  } | null>(null);

  // The first reply finishes in the draft chat in the same batch that gives
  // us its ID. Carry the completed exchange into the session before the next send.
  useLayoutEffect(() => {
    if (!sessionId || getSessionMessages(sessionId)) return;
    setSessionHistory(sessionId, messages);
    activateSession(sessionId);
  }, [sessionId, messages, activateSession, getSessionMessages, setSessionHistory]);

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(PANEL_WIDTH_KEY));
    if (stored) setPanelWidth(clampPanelWidth(stored));
  }, []);

  // Keep the app shell's reserved margin in exact sync with the panel width
  // so opening the copilot never leaves a trailing gap.
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--copilot-panel-width",
      `${panelWidth}px`
    );
  }, [panelWidth]);

  const startPanelResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = panelWidth;
    let width = startWidth;
    const onMove = (move: PointerEvent) => {
      width = clampPanelWidth(startWidth + (startX - move.clientX));
      setPanelWidth(width);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.localStorage.setItem(PANEL_WIDTH_KEY, String(width));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const hidden = useMemo(
    () =>
      !ready ||
      !authenticated ||
      pathname.startsWith("/login") ||
      pathname.startsWith("/invite") ||
      pathname.startsWith("/oauth") ||
      pathname.startsWith("/legal") ||
      pathname.startsWith("/privacy") ||
      pathname.startsWith("/terms") ||
      // An open artifact has its own chat, with Copilot as its default agent.
      /^\/library\/[^/]+/.test(pathname) ||
      pathname.startsWith("/studio/canvas") ||
      // Chat surfaces: the copilot is one of the agents there already.
      pathname === "/new" ||
      pathname.startsWith("/p/") ||
      pathname.startsWith("/register/") ||
      /^\/studio\/agents(\/|$)/.test(pathname),
    [authenticated, pathname, ready]
  );

  const loadCopilot = useCallback(async () => {
    if (!authenticated) return;
    setCopilotLoading(true);
    setCopilotError(null);
    try {
      if (isLocal) {
        const bridge = window.agentCommonsLocal;
        if (!bridge) throw new Error("Local workspace is unavailable");
        const state = await bridge.getState();
        const agent = state.agents.find((item) => item.id === "commons-local") ??
          state.agents.find((item) => item.name === "Commons Copilot");
        if (!agent) throw new Error("Commons Copilot is missing from this Local workspace.");
        setCopilot({
          agentId: agent.id,
          name: agent.name,
          avatar: agent.avatar || "/commons-copilot.png",
          modelId: agent.model || state.settings.defaultModel,
          copilotAccessMode: agent.copilotAccessMode ?? "confirm",
          copilotScopes: agent.copilotScopes ?? [],
        });
        setMode(agent.copilotAccessMode ?? "confirm");
        setScopes(agent.copilotScopes ?? []);
        return;
      }
      const response = await fetch("/api/copilot", { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      const agent = response.ok ? payload?.data ?? null : null;
      if (!agent?.agentId) {
        throw new Error(
          payload?.message || "Commons Copilot is not available right now.",
        );
      }
      setCopilot(agent);
      setMode(agent.copilotAccessMode ?? "confirm");
      setScopes(Array.isArray(agent.copilotScopes) ? agent.copilotScopes : []);
    } catch (error) {
      setCopilotError(
        error instanceof Error
          ? error.message
          : "Commons Copilot is not available right now.",
      );
    } finally {
      setCopilotLoading(false);
    }
  }, [authenticated, isLocal]);

  const loadChanges = useCallback(async () => {
    if (!authenticated) return;
    if (isLocal) { setChanges([]); return; }
    const response = await fetch("/api/copilot/changes", { cache: "no-store" });
    if (!response.ok) return;
    const payload = await response.json();
    setChanges(payload?.data ?? []);
  }, [authenticated, isLocal]);

  const loadSessions = useCallback(async () => {
    if (!copilot?.agentId) return;
    if (isLocal) {
      const bridge = window.agentCommonsLocal;
      if (!bridge) return;
      const state = await bridge.getState();
      setSessions(state.conversations
        .filter((item) => item.agentId === copilot.agentId)
        .map((item) => localConversationToSession(item)));
      return;
    }
    const response = await fetch(
      `/api/sessions/list?agentId=${encodeURIComponent(copilot.agentId)}`,
      { cache: "no-store" }
    );
    if (!response.ok) return;
    const payload = await response.json();
    setSessions(payload?.data ?? []);
  }, [copilot?.agentId, isLocal]);

  useEffect(() => {
    if (isLocal && open && copilot?.agentId) void window.agentCommonsLocal?.warmModel?.(copilot.agentId).catch(() => undefined);
  }, [isLocal, open, copilot?.agentId]);

  useEffect(() => {
    loadCopilot();
  }, [loadCopilot, authState.userId]);

  useEffect(() => {
    if (!copilot) return;
    loadChanges();
    const timer = window.setInterval(loadChanges, open ? 5_000 : 30_000);
    return () => window.clearInterval(timer);
  }, [copilot?.agentId, loadChanges, open]);

  useEffect(() => {
    window.addEventListener("copilot-change-created", loadChanges);
    return () =>
      window.removeEventListener("copilot-change-created", loadChanges);
  }, [loadChanges]);

  useEffect(() => {
    const openWithPrompt = (detail: CommonsCopilotPromptDetail) => {
      const text = detail?.text?.trim();
      if (!text && !detail?.attachment?.fileId) return;
      setOpen(true);
      setView("chat");
      if (detail.context) {
        setUiContext((current) => ({ ...current, ...detail.context }));
      }
      const intentId = detail.intentId?.trim();
      const now = Date.now();
      if (
        intentId &&
        recentExternalIntentRef.current?.intentId === intentId &&
        now - recentExternalIntentRef.current.openedAt < 2_000
      ) {
        return;
      }
      recentExternalIntentRef.current = intentId
        ? { intentId, openedAt: now }
        : null;
      setExternalPrompt({
        id: `external:${Date.now()}`,
        text,
        mode: detail.mode === "draft" ? "draft" : "send",
        attachment: detail.attachment,
      });
    };
    const onPrompt = (event: Event) => {
      takePendingCommonsCopilotPrompt();
      openWithPrompt((event as CustomEvent<CommonsCopilotPromptDetail>).detail);
    };
    window.addEventListener(COMMONS_COPILOT_PROMPT_EVENT, onPrompt);
    const onOpen = () => {
      setOpen(true);
      setView("chat");
    };
    window.addEventListener(COMMONS_COPILOT_OPEN_EVENT, onOpen);
    const pendingPrompt = takePendingCommonsCopilotPrompt();
    if (pendingPrompt) openWithPrompt(pendingPrompt);
    const openCreatorFromLocation = () => {
      if (window.location.hash !== CREATE_UI_PLUGIN_HASH) return;
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
      openWithPrompt({
        text: CREATE_UI_PLUGIN_PROMPT,
        mode: "draft",
        intentId: CREATE_UI_PLUGIN_INTENT_ID,
      });
    };
    window.addEventListener("hashchange", openCreatorFromLocation);
    openCreatorFromLocation();
    return () => {
      window.removeEventListener(COMMONS_COPILOT_PROMPT_EVENT, onPrompt);
      window.removeEventListener(COMMONS_COPILOT_OPEN_EVENT, onOpen);
      window.removeEventListener("hashchange", openCreatorFromLocation);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("commons-copilot-open", open && !hidden);
    return () =>
      document.documentElement.classList.remove("commons-copilot-open");
  }, [hidden, open]);

  useEffect(() => {
    let cancelled = false;
    const context = pageContext(pathname);
    const base = {
      ...context,
      ...developerPage?.context,
      pathname,
      pageTitle: document.title,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: navigator.language,
    };
    setUiContext(base);
    if (isLocal || !context.resourceType || !context.resourceId || !context.apiPath)
      return;
    fetch(context.apiPath, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!cancelled && payload?.data) {
          setUiContext({ ...base, resource: resourceContext(payload.data) });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname, isLocal, developerPage]);

  if (hidden) return null;

  const pending = changes.filter((change) => change.status === "pending");
  // Wait for the client to load Copilot before offering an interactive button.
  // Keep the console's retry path available if that request fails.
  const canLaunch = copilot || (isDevelopers && copilotError);
  const launcher = !open && canLaunch && (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Open Commons Copilot"
          onClick={() => {
            setOpen(true);
            setView("chat");
          }}
          className={cn(
            "fixed bottom-5 right-5 z-40 rounded-full border border-border bg-background p-1 transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isDevelopers ? "shadow-floating" : "shadow-lg hover:shadow-xl",
            // On phones a chat's composer owns the bottom edge.
            pathname.startsWith("/sessions/") && "max-md:hidden",
          )}
        >
          <AgentAvatar
            name={copilot?.name || "Commons Copilot"}
            src={copilot?.avatar || "/commons-copilot.png"}
            size={isDevelopers ? 44 : 52}
          />
          {!isDevelopers && (
            <span className="absolute -left-1 -top-1 rounded-full bg-foreground p-1 text-background shadow">
              <Sparkles className="h-3 w-3" />
            </span>
          )}
          {pending.length > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-semibold text-white">
              {pending.length}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="left" sideOffset={8} className="text-xs">
        Ask Commons Copilot
      </TooltipContent>
    </Tooltip>
  );

  if (!copilot) {
    if (!open) return launcher;
    return (
      <aside className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-background shadow-xl lg:w-[var(--copilot-panel-width,360px)]">
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
          <p className="text-sm font-medium">Commons Copilot</p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Copilot"
            className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          {copilotLoading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              <p className="text-sm text-muted-foreground">
                Opening Commons Copilot…
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium">Couldn’t open Copilot</p>
              <p className="max-w-xs text-xs leading-5 text-muted-foreground">
                {copilotError || "Commons Copilot could not be loaded."}
              </p>
              <Button size="sm" variant="outline" onClick={loadCopilot}>
                Try again
              </Button>
            </>
          )}
        </div>
      </aside>
    );
  }

  const recentlyApplied = changes
    .filter((change) => change.status === "applied")
    .slice(0, 2);
  // Inline reviews belong to the conversation they came from — a fresh chat
  // stays clean. Changes without a recorded session still show anywhere so
  // they remain reachable.
  const inlineChanges = sessionId
    ? [...pending, ...recentlyApplied].filter(
        (change) => !change.sessionId || change.sessionId === sessionId
      )
    : [];
  const attentionSessionIds = [
    ...new Set(
      pending
        .map((change) => change.sessionId)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  // A first run still writes to the shared draft until it gets its ID.
  // Once keyed, a reply can safely finish while another chat is open.
  const creatingSession = !sessionId && Boolean(messages.at(-1)?.isStreaming);

  const startNewChat = () => {
    activateSession("");
    setInputText("");
    setSessionId("");
    setExternalPrompt(null);
    recentExternalIntentRef.current = null;
    setView("chat");
  };

  const openSession = async (id: string) => {
    setLoadingSession(true);
    try {
      let history: unknown;
      if (isLocal) {
        const bridge = window.agentCommonsLocal;
        if (!bridge) throw new Error("Local workspace is unavailable");
        const state = await bridge.getState();
        const conversation = state.conversations.find((item) => item.id === id && item.agentId === copilot.agentId);
        if (!conversation) throw new Error("Could not load Local chat");
        history = localConversationToSession(conversation).history;
      } else {
        const response = await fetch(`/api/sessions/${id}?full=true`, {
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload?.message || "Could not load chat");
        history = (payload?.data ?? payload)?.history;
      }
      setSessionHistory(id, normalizeSessionHistory(history));
      activateSession(id);
      setInputText("");
      setExternalPrompt(null);
      setSessionId(id);
      setView("chat");
    } finally {
      setLoadingSession(false);
    }
  };

  const handleChange = async (
    change: CopilotChange,
    action?: "accept" | "reject" | "revert",
    reason?: string
  ) => {
    await loadChanges();
    if (!action) return;
    const verb =
      action === "accept"
        ? "approved"
        : action === "reject"
        ? "rejected"
        : "undid";
    const reasonText = reason ? ` Reason: ${reason}` : "";
    const studioUrl = change.resourceId
      ? studioResourceUrl(change.resourceType, change.resourceId)
      : null;
    setExternalPrompt({
      id: `${change.changeId}:${action}:${Date.now()}`,
      text: `I ${verb} the ${change.resourceType} change “${
        change.title
      }”.${reasonText}${
        studioUrl ? ` The canonical Studio link is ${studioUrl}.` : ""
      } Acknowledge this review action and explain the resulting state accurately.`,
    });
    setView("chat");
  };

  const saveAccess = async () => {
    setSaving(true);
    setSaved(false);
    try {
      if (isLocal) {
        const bridge = window.agentCommonsLocal;
        if (!bridge) throw new Error("Local workspace is unavailable");
        const state = await bridge.getState();
        const agent = state.agents.find((item) => item.id === copilot?.agentId);
        if (!agent) throw new Error("Local Copilot is unavailable");
        await bridge.saveAgent({
          id: agent.id,
          name: agent.name,
          instructions: agent.instructions,
          model: agent.model,
          copilotAccessMode: mode,
          copilotScopes: scopes,
        });
        setCopilot((current) => current && ({ ...current, copilotAccessMode: mode, copilotScopes: scopes }));
        setSaved(true);
        window.setTimeout(() => setSaved(false), 1600);
        return;
      }
      const response = await fetch("/api/copilot/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessMode: mode, scopes }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.message || "Could not save settings");
      setCopilot(payload.data);
      setMode(payload.data?.copilotAccessMode ?? "confirm");
      setScopes(
        Array.isArray(payload.data?.copilotScopes)
          ? payload.data.copilotScopes
          : []
      );
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1600);
    } finally {
      setSaving(false);
    }
  };

  const profileHref = `/studio/agents/${encodeURIComponent(copilot.agentId)}${
    sessionId
      ? `?section=sessions&session=${encodeURIComponent(sessionId)}`
      : ""
  }`;

  return (
    <>
      {launcher}
      {open && (
        <aside className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-background shadow-xl lg:w-[var(--copilot-panel-width,360px)]">
          {/* Drag the left edge to resize; width persists across sessions. */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize copilot panel"
            onPointerDown={startPanelResize}
            className="absolute inset-y-0 left-0 z-10 hidden w-1.5 cursor-col-resize touch-none hover:bg-border/80 lg:block"
          />
          <div className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
            <Link
              href={profileHref}
              onClick={() => setOpen(false)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 transition hover:bg-muted"
            >
              <AgentAvatar
                name={copilot.name}
                src={copilot.avatar || "/commons-copilot.png"}
                size={34}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{copilot.name}</p>
                <p
                  title={developerPage?.subtitle}
                  className="truncate text-[11px] text-muted-foreground"
                >
                  {developerPage?.subtitle ?? (sessionId
                    ? "Current Copilot session"
                    : "Agent Commons copilot")}
                </p>
              </div>
            </Link>

            <HeaderIcon
              label="Recent chats"
              disabled={creatingSession || loadingSession}
              active={view === "sessions"}
              onClick={() => {
                setView("sessions");
                loadSessions();
              }}
              icon={<Clock3 className="h-4 w-4" />}
              badge={pending.length}
            />
            <HeaderIcon
              label="Copilot settings"
              active={view === "settings"}
              onClick={() => setView("settings")}
              icon={<Settings2 className="h-4 w-4" />}
            />
            <HeaderIcon
              label="New chat"
              disabled={creatingSession || loadingSession}
              onClick={startNewChat}
              icon={<MessageSquarePlus className="h-4 w-4" />}
            />
            <HeaderIcon
              label="Close Copilot"
              onClick={() => setOpen(false)}
              icon={<X className="h-4 w-4" />}
            />
          </div>

          <div className="min-h-0 flex-1">
            {view === "chat" && (
              <SessionInterface
                agent={chatAgent as CommonAgent}
                session={null}
                agentId={copilot.agentId}
                sessionId={sessionId}
                userId={authState.userId || authState.walletAddress || ""}
                onSessionCreated={(createdSessionId) => {
                  setSessionId(createdSessionId);
                  recentExternalIntentRef.current = null;
                  loadSessions();
                }}
                isLoadingSession={loadingSession}
                allowComputer={false}
                uiContext={uiContext}
                externalPrompt={externalPrompt}
                conversationAddon={
                  inlineChanges.length ? (
                    <div className="mt-4 space-y-2 border-t pt-4">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Reviewable changes
                      </p>
                      <CopilotChangeList
                        changes={inlineChanges}
                        compact
                        onChanged={handleChange}
                      />
                    </div>
                  ) : null
                }
              />
            )}

            {view === "sessions" && (
              <ScrollArea className="h-full">
                <div className="p-3">
                  <div className="px-2 pb-2 pt-1">
                    <h2 className="text-sm font-medium">Recent chats</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Continue an earlier Copilot session.
                    </p>
                  </div>
                  <SessionsList
                    sessions={sessions}
                    currentSessionId={sessionId}
                    onSelect={(id) => void openSession(id)}
                    emptyLabel="No previous chats yet."
                    attentionSessionIds={attentionSessionIds}
                  />
                </div>
              </ScrollArea>
            )}

            {view === "settings" && (
              <ScrollArea className="h-full">
                <div className="space-y-5 p-4">
                  <div>
                    <h2 className="text-sm font-medium">Access policy</h2>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      Choose when Copilot may apply changes automatically.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {(
                      [
                        [
                          "confirm",
                          "Manual approval",
                          "Review every change in chat.",
                        ],
                        [
                          "scoped",
                          "Automatic in scopes",
                          "Selected resource types apply automatically.",
                        ],
                        [
                          "full",
                          "Full account access",
                          "Account changes apply immediately and remain auditable.",
                        ],
                      ] as const
                    ).map(([value, title, description]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setMode(value)}
                        className={cn(
                          "w-full rounded-xl border p-3 text-left transition",
                          mode === value
                            ? "border-foreground bg-muted/50"
                            : "hover:bg-muted/30"
                        )}
                      >
                        <div className="flex gap-3">
                          <span
                            className={cn(
                              "mt-0.5 h-3.5 w-3.5 rounded-full border",
                              mode === value && "border-4 border-foreground"
                            )}
                          />
                          <span>
                            <span className="block text-sm font-medium">
                              {title}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                              {description}
                            </span>
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                  {mode === "scoped" && (
                    <div className="rounded-xl border p-3">
                      <p className="mb-3 text-xs font-medium">
                        Automatic scopes
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        {SCOPES.map(([value, label]) => (
                          <Label
                            key={value}
                            className="flex cursor-pointer items-center gap-2 text-xs font-normal"
                          >
                            <Checkbox
                              checked={scopes.includes(value)}
                              onCheckedChange={(checked) =>
                                setScopes((current) =>
                                  checked
                                    ? [...new Set([...current, value])]
                                    : current.filter((scope) => scope !== value)
                                )
                              }
                            />
                            {label}
                          </Label>
                        ))}
                      </div>
                    </div>
                  )}
                  <Button
                    className="w-full"
                    disabled={saving}
                    onClick={saveAccess}
                  >
                    {saved ? (
                      <>
                        <Check className="mr-1.5 h-4 w-4" /> Saved
                      </>
                    ) : saving ? (
                      <>
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />{" "}
                        Saving…
                      </>
                    ) : (
                      "Save access policy"
                    )}
                  </Button>
                  <p className="text-[11px] leading-5 text-muted-foreground">
                    Ownership, secrets, system behavior, and security boundaries
                    are never delegated.
                  </p>
                </div>
              </ScrollArea>
            )}
          </div>
        </aside>
      )}
    </>
  );
}

function HeaderIcon({
  label,
  icon,
  onClick,
  active,
  disabled,
  badge,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  badge?: number;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          disabled={disabled}
          className={cn("relative h-8 w-8 shrink-0", active && "bg-muted")}
          onClick={onClick}
        >
          {icon}
          {Boolean(badge) && (
            <span className="absolute right-0 top-0 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-background" />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function pageContext(pathname: string) {
  const match = pathname.match(
    /^\/studio\/(agents|workflows|tasks|tools|skills)\/([^/]+)/
  );
  if (!match) return { routeName: routeName(pathname) };
  const singular = match[1].slice(0, -1) as
    | "agent"
    | "workflow"
    | "task"
    | "tool"
    | "skill";
  const id = decodeURIComponent(match[2]);
  if (id === "create" || id === "new") {
    return { routeName: `create ${singular}` };
  }
  return {
    routeName: `${singular} detail`,
    resourceType: singular,
    resourceId: id,
    apiPath: `/api/${match[1]}/${encodeURIComponent(id)}`,
  };
}

function routeName(pathname: string) {
  const route = pathname.match(
    /^\/studio\/(agents|workflows|tasks|tools|skills)/
  )?.[1];
  return route
    ? `${route} list`
    : pathname.startsWith("/studio")
    ? "Studio"
    : "Agent Commons";
}

function resourceContext(value: Record<string, any>) {
  const allowed = [
    "name",
    "title",
    "description",
    "status",
    "agentId",
    "workflowId",
    "taskId",
    "toolId",
    "skillId",
    "scheduledFor",
    "isRecurring",
  ];
  return Object.fromEntries(
    allowed
      .filter((key) => value[key] !== undefined)
      .map((key) => [key, value[key]])
  );
}

function studioResourceUrl(type: string, id: string) {
  const plural: Record<string, string> = {
    agent: "agents",
    workflow: "workflows",
    task: "tasks",
    tool: "tools",
    skill: "skills",
  };
  return plural[type]
    ? `/studio/${plural[type]}/${encodeURIComponent(id)}`
    : null;
}

export default FloatingCommonsCopilot;
