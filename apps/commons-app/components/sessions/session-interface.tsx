"use client";

import { HandsFreeChat } from "@/components/agents/hands-free-chat";

import { useRef, useEffect, useState, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { nextSetupStep, setupForSession, type SetupStep } from "@/lib/agent-setup";
import { localSetupHelp } from "@/lib/setup-drafts";
import { CommonsAppsBar } from "@/components/plugins/apps-bar";
import {
  appResponseMessage,
  type AppChatResponse,
} from "@/components/plugins/app-chat-card";
import { ChevronDown, Loader2, Monitor } from "lucide-react";
import ExecutionWidget from "@/components/sessions/chat/execution-widget";
import ChatInputBox, {
  type ComposerLaunch,
  type ExternalComposerPrompt,
} from "./chat/chat-input-box";
import InitiatorMessage from "./chat/initiator-message";
import AgentOutput from "./chat/agent-output";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { CommonAgent } from "@/types/agent";
import { Button } from "@/components/ui/button";
import {
  isActiveComputer,
  type AgentComputer,
  type ComputerRuntimeTab,
} from "@/components/computers/computer-types";
import { AgentComputerSurface } from "@/components/computers/agent-computer-surface";
import { CodeProjectSurface } from "@/components/code-projects/code-project-surface";
import { cn } from "@/lib/utils";
import { normalizeConversationStarters } from "@/lib/conversation-starters";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { useAgentContext } from "@/context/AgentContext";
import { ArtifactSurface } from "@/components/artifacts/artifact-surface";
import { editedPreview, type ChatPreview } from "@/lib/chat-controls";
import { TrajectoryView } from "@/components/provenance/trajectory-view";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { InlineApprovals } from "@/components/desktop/approval-widgets";

import { chatSettings } from "@/lib/tools/chat-settings";
const InlineSettings = dynamic(() => import("./chat/inline-settings").then(m => m.InlineSettings), { ssr: false });
const AgentSetupChat = dynamic(() => import("@/components/agents/setup/agent-setup-chat").then((m) => m.AgentSetupChat));

interface Message {
  role: string;
  content: string;
  timestamp: string;
  metadata?: {
    attachments?: Array<{
      fileId: string;
      name: string;
      mimeType: string;
      kind?: string;
      sizeBytes?: number;
    }>;
    toolCalls?: Array<{
      name: string;
      args: any;
      result?: any;
    }>;
    agentCalls?: Array<{
      agentId: string;
      message: string;
      response?: any;
      sessionId?: string;
    }>;
    computerRequest?: {
      enabled: boolean;
    };
    localConversationId?: string;
  };
  isStreaming?: boolean;
}

interface SessionInterfaceImprovedProps {
  hostActionUrl?: string | null;
  height?: string;
  agent: CommonAgent | null;
  session: any;
  agentId: string;
  sessionId: string;
  userId?: string;
  onToolsChange?: () => void;
  onAgentUpdated?: (agent: CommonAgent) => void;
  onSessionCreated?: (sessionId: string, title?: string) => void;
  isLoadingSession?: boolean;
  isRedirecting?: boolean;
  /** A message to auto-send once on mount (handed off from the agents launcher). */
  initialPrompt?: string | null;
  onInitialPromptSent?: () => void;
  /** A launched first message with attachments and knowledge, sent once. */
  initialLaunch?: ComposerLaunch | null;
  onInitialLaunchSent?: () => void;
  projectId?: string;
  /** New chats hand their first message to this callback (opens /sessions/[id]). */
  onLaunch?: (launch: ComposerLaunch, existingSessionId?: string) => void;
  launching?: boolean;
  /**
   * Optional content (e.g. a back button + title) rendered in a slim bar
   * above the conversation. When present the computer button moves into
   * this bar instead of floating over the messages.
   */
  header?: React.ReactNode;
  /** Copilot side chat deliberately omits the agent-computer surface. */
  allowComputer?: boolean;
  /** Content rendered as part of the conversation, above the composer. */
  conversationAddon?: React.ReactNode;
  uiContext?: Record<string, unknown>;
  externalPrompt?: ExternalComposerPrompt | null;
  viewMode?: "chat" | "trajectory";
  /** Context chips shown above the composer's message field. */
  composerHeader?: React.ReactNode;
  /** Called once a message is sent from the composer. */
  onComposerSent?: () => void;
  /** Context appended to messages in Private Local (see ChatInputBox). */
  composerLocalContext?: string;
  composerPlaceholder?: string;
  /** `compact` keeps the one-line composer pinned to the bottom, chat-app style. */
  composerVariant?: "default" | "compact";
  /** Shown just above the composer, e.g. the project picker for a new chat. */
  composerAccessory?: React.ReactNode;
  /**
   * A first message still on its way (the session is being created or
   * loaded). It shows as the opening turn with the agent thinking, exactly
   * like a live run, so starting a chat never flashes an empty screen.
   */
  pendingLaunch?: ComposerLaunch | null;
  /** Show when each agent turn finished, next to the agent's name. */
  showResponseTimes?: boolean;
}

function ExpandableToolCard({ tools }: { tools: Message[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="my-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="group inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <span>
          {tools.length} tool call{tools.length > 1 ? "s" : ""}
        </span>
        <ChevronDown
          className={`h-3 w-3 text-muted-foreground/60 transition-transform group-hover:text-foreground ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          {tools.map((tool, idx) => (
            <pre
              key={idx}
              className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 text-xs text-muted-foreground"
            >
              {tool.content}
            </pre>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SessionInterfaceImproved({
  hostActionUrl,
  height,
  agent,
  session,
  agentId,
  sessionId,
  userId,
  onToolsChange,
  onAgentUpdated,
  onSessionCreated,
  isLoadingSession = false,
  isRedirecting = false,
  initialPrompt,
  onInitialPromptSent,
  initialLaunch,
  onInitialLaunchSent,
  projectId,
  onLaunch,
  launching,
  header,
  allowComputer = true,
  conversationAddon,
  uiContext,
  externalPrompt,
  viewMode = "chat",
  composerHeader,
  onComposerSent,
  composerLocalContext,
  composerPlaceholder,
  composerVariant = "default",
  composerAccessory,
  pendingLaunch,
  showResponseTimes = false,
}: SessionInterfaceImprovedProps) {
  const { mode } = useWorkspaceMode();
  useEffect(() => {
    if (mode === "private-local" && agentId) void window.agentCommonsLocal?.warmModel?.(agentId).catch(() => undefined);
  }, [mode, agentId, agent?.modelId]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<any[]>(session?.tasks || []);
  const [childSessions, setChildSessions] = useState<any[]>(
    session?.childSessions || [],
  );
  const [spaces, setSpaces] = useState<any[]>(session?.spaces || []);
  const [computerOpen, setComputerOpen] = useState(false);
  const [sessionComputer, setSessionComputer] = useState<AgentComputer | null>(
    null,
  );
  const [computerRuntimeTab, setComputerRuntimeTab] =
    useState<ComputerRuntimeTab>("files");
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [openArtifact, setOpenArtifact] = useState<ChatPreview | null>(null);

  // Surface width drives the empty-state layout: wide surfaces center the
  // composer with one starter row; narrow ones (phones, the copilot panel)
  // keep the composer at the bottom and stack starters one per row.
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [isNarrowSurface, setIsNarrowSurface] = useState(false);
  useEffect(() => {
    const node = surfaceRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? 0;
      setIsNarrowSurface(width > 0 && width < 640);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { messages, setInputText } = useAgentContext();
  const setup = useMemo(() => !isLoadingSession && typeof window !== "undefined"
    ? setupForSession(agent, session, sessionId, userId, mode === "private-local") : undefined,
    [agent, session, sessionId, userId, mode, isLoadingSession]);
  const [question, setQuestion] = useState<{ key: string; step?: SetupStep }>();
  const setupStep = setup && (question?.key === setup.key ? question.step : nextSetupStep(setup.replies));
  const greeting = (agent as any)?.greeting as string | undefined;
  const conversationStarters = normalizeConversationStarters(
    (agent as any)?.conversationStarters,
  );

  const groupedItems = useMemo(() => {
    type Item =
      | { type: "message"; message: Message }
      | { type: "toolGroup"; tools: Message[] };

    const items: Item[] = [];
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (msg.role === "tool") {
        const tools: Message[] = [];
        while (i < messages.length && messages[i].role === "tool") {
          tools.push(messages[i]);
          i += 1;
        }
        i -= 1;
        items.push({ type: "toolGroup", tools });
      } else {
        items.push({ type: "message", message: msg });
      }
    }
    return items;
  }, [messages]);

  // When each agent turn finished: the time of its last reply, keyed by the
  // message that shows the agent's name. Turns still streaming get none.
  const turnFinishedAt = useMemo(() => {
    const finished = new Map<number, string>();
    if (!showResponseTimes) return finished;
    let headerIndex: number | null = null;
    let lastTimestamp: string | null = null;
    let streaming = false;
    const close = () => {
      if (headerIndex !== null && lastTimestamp && !streaming) finished.set(headerIndex, lastTimestamp);
      headerIndex = null;
      lastTimestamp = null;
      streaming = false;
    };
    groupedItems.forEach((item, index) => {
      if (item.type !== "message") return;
      const role = item.message.role;
      if (role === "user" || role === "human") return close();
      if (role !== "ai") return;
      if (headerIndex === null) headerIndex = index;
      lastTimestamp = item.message.timestamp;
      streaming = streaming || Boolean(item.message.isStreaming);
    });
    close();
    return finished;
  }, [groupedItems, showResponseTimes]);

  // Get the last message content for tracking streaming updates
  const lastMessageContent = messages[messages.length - 1]?.content;
  const isStreaming = messages[messages.length - 1]?.isStreaming;
  const offeredSettings = useMemo(() => {
    if (isLoadingSession || isStreaming || setupStep || mode === "private-local" || !userId || !agent ||
      !sessionId || session?.sessionId !== sessionId || session.agentId !== agentId || agent.agentId !== agentId ||
      ((agent as CommonAgent & { ownerUserId?: string }).ownerUserId || agent.owner) !== userId ||
      (session.initiator && session.initiator !== userId)) return;
    return chatSettings(messages);
  }, [agent, agentId, messages, userId, sessionId, session, isLoadingSession, isStreaming, setupStep, mode]);

  // Smooth scroll to bottom using bottom marker
  const scrollToBottom = useCallback((smooth = true) => {
    if (bottomRef.current) {
      bottomRef.current.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "end",
      });
    }
  }, []);

  // Scroll on new messages
  useEffect(() => {
    scrollToBottom(true);
  }, [messages.length, scrollToBottom]);

  // When a page opens beside chat, the same messages rewrap into a taller
  // column. Keep the latest turn in sight unless the reader scrolled back.
  const hasMessages = messages.length > 0;
  useEffect(() => {
    const thread = scrollRef.current;
    const viewport = thread?.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (!thread || !viewport || !hasMessages || typeof ResizeObserver === "undefined") return;
    let width = viewport.clientWidth;
    let height = viewport.clientHeight;
    let following = true;
    let contentHeight = thread.offsetHeight;
    const remember = () => {
      if (viewport.clientWidth === width && viewport.clientHeight === height && thread.offsetHeight === contentHeight)
        following = viewport.scrollHeight - viewport.scrollTop - height < 64;
    };
    const observer = new ResizeObserver(() => {
      if (!viewport.clientWidth || !viewport.clientHeight) return;
      const resized = width !== viewport.clientWidth || height !== viewport.clientHeight;
      const grew = thread.offsetHeight > contentHeight;
      width = viewport.clientWidth;
      height = viewport.clientHeight;
      contentHeight = thread.offsetHeight;
      // A live browser card can arrive without a new message or text delta.
      if (following && (resized || (grew && thread.querySelector("[data-live-browser-check]"))))
        viewport.scrollTop = viewport.scrollHeight;
    });
    viewport.addEventListener("scroll", remember);
    observer.observe(viewport);
    observer.observe(thread);
    return () => {
      viewport.removeEventListener("scroll", remember);
      observer.disconnect();
    };
  }, [hasMessages, sessionId]);

  // Scroll during streaming with throttling
  useEffect(() => {
    if (isStreaming && lastMessageContent) {
      const timeoutId = setTimeout(() => {
        scrollToBottom(true);
      }, 100); // Throttle to every 100ms during streaming
      return () => clearTimeout(timeoutId);
    }
  }, [lastMessageContent, isStreaming, scrollToBottom]);

  useEffect(() => {
    if (sessionId && session) {
      setTasks(session.tasks || []);
      setChildSessions(session.childSessions || []);
      setSpaces(session.spaces || []);
    }
  }, [session, sessionId]);

  // Refresh tasks from API after streaming ends or on mount
  const fetchTasks = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await fetch(`/api/tasks?sessionId=${sessionId}`);
      if (res.ok) {
        const data = await res.json();
        setTasks(data?.data || []);
      }
    } catch {
      // silent — tasks will stay stale if request fails
    }
  }, [sessionId]);

  const fetchAgentComputer = useCallback(async () => {
    if (mode === "private-local") { setSessionComputer(null); return; }
    if (!agentId || !allowComputer) return;
    try {
      const res = await fetch(`/api/agents/${agentId}/computer`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const computer = data?.data?.computer ?? data?.data ?? null;
        setSessionComputer(computer?.computerId ? computer : null);
      }
    } catch {
      // Computer status is a lightweight hint here; the drawer can refresh itself.
    }
  }, [agentId, allowComputer, mode]);

  useEffect(() => {
    fetchAgentComputer();
  }, [fetchAgentComputer, messages.length, isStreaming]);

  useEffect(() => {
    if (!isStreaming) return;
    const interval = setInterval(() => {
      fetchAgentComputer();
    }, 3000);
    return () => clearInterval(interval);
  }, [fetchAgentComputer, isStreaming]);

  useEffect(() => {
    // Computer activity keeps the drawer state fresh but no longer forces it
    // open — the inline mini computer window in the chat covers the live view.
    const handleComputerActivity = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          tab?: ComputerRuntimeTab;
          computerId?: string;
        }>
      ).detail;
      if (detail?.tab) setComputerRuntimeTab(detail.tab);
      fetchAgentComputer();
    };
    // Clicking the mini computer window opens the full drawer on the right tab.
    const handleComputerOpen = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          tab?: ComputerRuntimeTab;
          computerId?: string;
        }>
      ).detail;
      if (detail?.tab) setComputerRuntimeTab(detail.tab);
      setComputerOpen(true);
      fetchAgentComputer();
    };
    const handleProjectOpen = (event: Event) => {
      const projectId = (event as CustomEvent<{ projectId?: string }>).detail
        ?.projectId;
      if (projectId) {
        setComputerOpen(false);
        setOpenArtifact(null);
        setOpenProjectId(projectId);
      }
    };
    window.addEventListener("agent-computer-activity", handleComputerActivity);
    window.addEventListener("agent-computer-open", handleComputerOpen);
    window.addEventListener("code-project-open", handleProjectOpen);
    return () => {
      window.removeEventListener(
        "agent-computer-activity",
        handleComputerActivity,
      );
      window.removeEventListener("agent-computer-open", handleComputerOpen);
      window.removeEventListener("code-project-open", handleProjectOpen);
    };
  }, [fetchAgentComputer]);

  // Poll tasks while any task is active (started/in_progress), stop when all terminal
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const startTaskPolling = useCallback(() => {
    if (pollIntervalRef.current) return;
    pollIntervalRef.current = setInterval(() => {
      fetchTasks().then(() => {
        setTasks((current) => {
          const hasActive = current.some((t: any) =>
            ["started", "running", "in_progress", "pending"].includes(
              (t as any).status,
            ),
          );
          if (!hasActive && pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }
          return current;
        });
      });
    }, 4000);
  }, [fetchTasks]);

  const stopTaskPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  // When streaming ends, fetch tasks once then start polling if any are active
  const prevIsStreamingRef = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    const wasStreaming = prevIsStreamingRef.current;
    prevIsStreamingRef.current = isStreaming;

    if (wasStreaming && !isStreaming) {
      // Streaming just ended — fetch fresh tasks
      fetchTasks().then(() => {
        setTasks((current) => {
          const hasActive = current.some((t: any) =>
            ["started", "running", "in_progress", "pending"].includes(
              (t as any).status,
            ),
          );
          if (hasActive) startTaskPolling();
          return current;
        });
      });
      fetchAgentComputer();
    }
  }, [isStreaming, fetchTasks, fetchAgentComputer, startTaskPolling]);

  // Clean up polling on unmount
  useEffect(() => () => stopTaskPolling(), [stopTaskPolling]);

  const computerButton =
    allowComputer && !computerOpen ? (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn(
          "relative h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground",
          !header && "absolute right-4 top-4 z-10",
        )}
        title="Agent computer"
        aria-label="Agent computer"
        onClick={() => {
          setOpenArtifact(null);
          setOpenProjectId(null);
          setComputerOpen(true);
          fetchAgentComputer();
        }}
      >
        <Monitor className="h-4 w-4" />
        {isActiveComputer(sessionComputer) && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-background" />
        )}
      </Button>
    ) : null;

  // Composer prompts come from the page (externalPrompt) and from Commons
  // apps an agent showed in this chat. The most recent one wins.
  const [composerPrompt, setComposerPrompt] =
    useState<ExternalComposerPrompt | null>(externalPrompt ?? null);
  useEffect(() => {
    if (externalPrompt) setComposerPrompt(externalPrompt);
  }, [externalPrompt]);
  const sendAppResponse = useCallback((response: AppChatResponse) => {
    setComposerPrompt({
      id: `app-response:${response.widgetId}`,
      text: appResponseMessage(response),
      mode: "send",
    });
  }, []);

  const composer = hostActionUrl ? (
    <div className="rounded-xl border border-border bg-muted p-4 text-sm">
      <p>This conversation runs in Common Business. Review actions and continue there.</p>
      <a href={hostActionUrl} className="mt-2 inline-block font-medium underline">Open business copilot</a>
    </div>
  ) : (
    <ChatInputBox
      voiceAgent={agent}
      agentId={agentId}
      sessionId={sessionId}
      userId={userId || ""}
      onSessionCreated={onSessionCreated}
      disabled={isRedirecting || isLoadingSession}
      initialPrompt={initialPrompt}
      onInitialPromptSent={onInitialPromptSent}
      initialLaunch={initialLaunch}
      onInitialLaunchSent={onInitialLaunchSent}
      projectId={projectId}
      onLaunch={!sessionId ? onLaunch : undefined}
      launching={launching}
      allowComputer={allowComputer}
      uiContext={setupStep ? {
        ...uiContext,
        resourceType: "agent",
        resourceId: agentId,
        routeName: "Agent setup",
        resource: { setupStep, setupStyle: "guided" },
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      } : openArtifact && mode !== "private-local" ? {
        activeLibraryItemId: openArtifact.fileId,
        pageTitle: openArtifact.name,
        routeName: "Library preview",
      } : uiContext}
      onPreviewEdit={openArtifact && !setupStep && mode !== "private-local" ? calls => {
        void editedPreview(openArtifact, calls).then(next => {
          if (next) setOpenArtifact(current => current === openArtifact ? next : current);
        });
      } : undefined}
      externalPrompt={composerPrompt?.setupOnly && !setupStep ? null : composerPrompt}
      headerSlot={composerHeader}
      onSent={() => {
        if (composerPrompt?.setupOnly) setComposerPrompt(null);
        onComposerSent?.();
      }}
      localContext={setupStep ? localSetupHelp(setupStep) : composerLocalContext}
      placeholder={setupStep ? {
        purpose: "What should I do?",
        appearance: "Ask about looks or voice…",
        tools: "Ask about apps…",
        routines: "What task and when?",
        computer: "Ask about access…",
        review: "Tell me what to change…",
      }[setupStep] : composerPlaceholder}
      variant={composerVariant}
    />
  );

  const pendingFirst = messages.length === 0 ? (pendingLaunch ?? initialLaunch ?? null) : null;
  // Chat-app surfaces keep the composer at the bottom, like any messenger.
  const showCenteredEmptyState =
    !setup && composerVariant !== "compact" && !isNarrowSurface && !isLoadingSession && messages.length === 0 && !pendingFirst;

  return (
    <div
      className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden"
      style={height ? { height } : undefined}
    >
      {/* Chat column: header bar, flexible messages area, pinned input.
          The input is a shrink-0 flex row, so attachment chips and the
          computer chip grow it upward by shrinking the messages area —
          nothing ever pushes the composer out of view. */}
      <div
        ref={surfaceRef}
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col",
          computerOpen || openProjectId || openArtifact ? "flex-1" : "w-full",
        )}
      >
        {header ? (
          <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2">
            <div className="min-w-0 flex-1">{header}</div>
            <CommonsAppsBar />
            {computerButton}
          </div>
        ) : (
          computerButton
        )}
        {viewMode === "trajectory" && (
          <div className="absolute inset-x-0 bottom-0 top-12 z-20 bg-page">
            <TrajectoryView sessionId={sessionId} />
          </div>
        )}
        <HandsFreeChat sessionId={sessionId} scope={`${mode}:${agentId}:${sessionId}:${viewMode}`}>
        {showCenteredEmptyState ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex min-h-full flex-col items-center justify-center px-4 py-8">
              <div className="w-full max-w-[46rem]">
                <div className="mb-6 flex flex-col items-center gap-4 text-center">
                  <AgentAvatar
                    agentId={agentId}
                    name={agent?.name}
                    src={(agent as any)?.avatar}
                    size={56}
                  />
                  {greeting && (
                    <h2 className="text-xl font-normal tracking-tight text-foreground sm:text-2xl">
                      {greeting}
                    </h2>
                  )}
                </div>
                {composerAccessory && <div className="mb-2">{composerAccessory}</div>}
                {composer}
                {conversationStarters.length > 0 && (
                  <div className="mt-3 grid w-full grid-flow-col auto-cols-fr gap-2">
                    {conversationStarters.map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        title={starter.prompt}
                        className="min-w-0 rounded-xl border border-border bg-white px-3 py-2.5 text-center text-sm text-muted-foreground shadow-card transition-colors hover:bg-muted hover:text-foreground"
                        onClick={() => setInputText(starter.prompt)}
                      >
                        <span className="block truncate">{starter.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <ScrollArea className="min-h-0 flex-1" scrollHideDelay={100}>
            <div
              className="container mx-auto max-w-[46rem] px-4 pb-6 pt-4"
              ref={scrollRef}
            >
              {pendingFirst ? (
                <>
                  <InitiatorMessage
                    message={pendingFirst.text}
                    timestamp={new Date().toISOString()}
                    metadata={pendingFirst.attachments.length ? { attachments: pendingFirst.attachments } : undefined}
                  />
                  <AgentOutput
                    content=""
                    isStreaming
                    agentName={agent?.name}
                    agentId={agentId}
                    agentAvatar={(agent as any)?.avatar}
                    showAgentHeader
                    sessionId={sessionId}
                  />
                  <div ref={bottomRef} />
                </>
              ) : isLoadingSession && messages.length === 0 ? null : !setup && messages.length === 0 &&
                (greeting || conversationStarters.length > 0 || composerVariant === "compact") ? (
                <div className="flex min-h-[45vh] flex-col justify-center py-8">
                  <div className="space-y-6">
                    {composerVariant === "compact" ? (
                      // A new chat introduces the agent, like opening a contact.
                      <div className="flex flex-col items-center gap-3 text-center">
                        <AgentAvatar agentId={agentId} name={agent?.name} src={(agent as any)?.avatar} size={64} />
                        <div className="max-w-sm">
                          <p className="text-base font-medium">{agent?.name}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {greeting || (agent as any)?.description || "Send a message to start."}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-4 text-center">
                        <AgentAvatar
                          agentId={agentId}
                          name={agent?.name}
                          src={(agent as any)?.avatar}
                          size={56}
                        />
                        {greeting && (
                          <h2 className="text-xl font-normal tracking-tight text-foreground sm:text-2xl">
                            {greeting}
                          </h2>
                        )}
                      </div>
                    )}
                    {conversationStarters.length > 0 && (
                      <div
                        // Narrow surfaces stack starters one per row; chat
                        // surfaces wrap them as pills; wide surfaces use the
                        // centered layout above instead.
                        className={composerVariant === "compact" ? "flex flex-wrap justify-center gap-2" : "grid w-full grid-cols-1 gap-2"}
                      >
                        {conversationStarters.map((starter) => (
                          <button
                            key={starter.label}
                            type="button"
                            title={starter.prompt}
                            className={cn(
                              "min-w-0 border border-border bg-white text-center text-sm text-muted-foreground shadow-card transition-colors hover:bg-muted hover:text-foreground",
                              composerVariant === "compact" ? "max-w-[16rem] rounded-full px-3.5 py-1.5" : "rounded-xl px-3 py-2.5",
                            )}
                            onClick={() => setInputText(starter.prompt)}
                          >
                            <span className="block truncate">
                              {starter.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {conversationAddon}
                    <InlineApprovals sessionId={sessionId} />
                  </div>
                  <div ref={bottomRef} />
                </div>
              ) : (
                <>
                  {(() => {
                    // The agent identity row appears on the first agent message
                    // after a user turn only — consecutive agent messages flow
                    // together without repeating the avatar.
                    let lastMessageRole: string | null = null;
                    const turns = groupedItems.map((item, index) => {
                      if (item.type === "message") {
                        const { message } = item;
                        if (
                          message.role === "user" ||
                          message.role === "human"
                        ) {
                          lastMessageRole = "human";
                          return (
                            <InitiatorMessage
                              key={index}
                              message={message.content}
                              timestamp={message.timestamp}
                              metadata={message.metadata}
                              onOpenArtifact={(artifact) => {
                                if (mode === "private-local") {
                                  const localConversationId = message.metadata?.localConversationId ?? sessionId;
                                  void window.agentCommonsLocal?.openArtifact(localConversationId, artifact.fileId);
                                  return;
                                }
                                setComputerOpen(false);
                                setOpenProjectId(null);
                                setOpenArtifact(artifact);
                              }}
                            />
                          );
                        }
                        if (message.role === "ai") {
                          const showAgentHeader = lastMessageRole !== "ai";
                          lastMessageRole = "ai";
                          const key = message.isStreaming
                            ? `ai-streaming-${index}`
                            : index;
                          return (
                            <AgentOutput
                              key={key}
                              content={message.content}
                              metadata={message.metadata}
                              isStreaming={message.isStreaming}
                              computer={sessionComputer}
                              agentName={agent?.name}
                              agentId={agentId}
                              agentAvatar={(agent as any)?.avatar}
                              showAgentHeader={showAgentHeader}
                              respondedAt={showAgentHeader ? turnFinishedAt.get(index) : undefined}
                              onOpenArtifact={(artifact) => {
                                if (mode === "private-local") {
                                  const localConversationId = message.metadata?.localConversationId ?? sessionId;
                                  void window.agentCommonsLocal?.openArtifact(localConversationId, artifact.fileId);
                                  return;
                                }
                                setComputerOpen(false);
                                setOpenProjectId(null);
                                setOpenArtifact(artifact);
                              }}
                              sessionId={sessionId}
                              onAppRespond={sendAppResponse}
                              onResourcesApproved={() => setComposerPrompt({ id: `resource-approval:${Date.now()}`, text: "I approved the temporary computer resources. Continue the task, wait for the computer to be ready and verify available hardware before using it. Release the temporary resources when finished.", mode: "send" })}
                            />
                          );
                        }
                        return null;
                      }

                      return (
                        <ExpandableToolCard key={index} tools={item.tools} />
                      );
                    });
                    return setup && agent ? (
                      <AgentSetupChat
                        key={setup.key}
                        setup={setup}
                        agent={agent}
                        sessionId={sessionId}
                        turnData={groupedItems.map((item) => item.type === "message" ? item.message : undefined)}
                        onAgentUpdated={onAgentUpdated}
                        streaming={Boolean(isStreaming)}
                        onDraftRequest={(final) => setComposerPrompt({
                          id: `draft:${Date.now()}`,
                          mode: "send",
                          setupOnly: true,
                          text: final ? "Review my setup using everything we’ve discussed." : "Suggest a role for yourself based on what I’ve shared.",
                        })}
                        onStep={(step) => setQuestion({ key: setup.key, step })}
                        local={mode === "private-local"}
                        turns={turns}
                        onToolsChange={onToolsChange}
                        onComputerChange={fetchAgentComputer}
                      />
                    ) : turns;
                  })()}
                  {conversationAddon}
                  {offeredSettings && agent && (
                    <InlineSettings key={`${agentId}:${sessionId}:${offeredSettings.turn}`}
                      area={offeredSettings.area} goal={offeredSettings.goal} agent={agent} sessionId={sessionId}
                      allowComputer={allowComputer} onComputerChange={fetchAgentComputer}
                      onToolsChange={onToolsChange} onAgentUpdated={onAgentUpdated} />
                  )}
                  {/* Bottom marker for auto-scroll */}
                  <div ref={bottomRef} />
                </>
              )}
            </div>
          </ScrollArea>
        )}

        {!showCenteredEmptyState && (
          <div className="container mx-auto w-full max-w-[46rem] shrink-0 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:px-4 sm:pb-4">
            {composerAccessory && <div className="mb-2">{composerAccessory}</div>}
            {composer}
          </div>
        )}

        {!setupStep && <ExecutionWidget
          sessionId={sessionId}
          tasks={setup ? tasks.filter((task) => !(task.status === "pending" && task.context?.setupDraft)) : tasks}
          childSessions={childSessions}
          spaces={spaces}
        />}
        </HandsFreeChat>
      </div>

      {allowComputer && computerOpen && (
        <AgentComputerSurface
          conversationId={sessionId || undefined}
          agentId={agentId}
          activeTab={computerRuntimeTab}
          autoRefresh={computerOpen || Boolean(isStreaming)}
          onClose={() => setComputerOpen(false)}
        />
      )}
      {allowComputer && openProjectId && (
        <CodeProjectSurface
          agentId={agentId}
          projectId={openProjectId}
          autoRefresh={Boolean(isStreaming)}
          onClose={() => setOpenProjectId(null)}
        />
      )}
      {openArtifact && (
        <ArtifactSurface
          key={`${openArtifact.fileId}:${openArtifact.refresh ?? 0}`}
          artifact={openArtifact}
          onClose={() => setOpenArtifact(null)}
          onRevise={(artifact) => {
            const name = artifact.name || "this artifact";
            const preservationNote =
              artifact.kind === "pdf" ||
              artifact.mimeType === "application/pdf" ||
              name.toLowerCase().endsWith(".pdf")
                ? " Preserve its existing fonts, styling, spacing, and page layout."
                : "";
            setInputText(
              `Please revise "${name}" (fileId: ${artifact.fileId}).${preservationNote} `,
            );
          }}
        />
      )}
    </div>
  );
}
