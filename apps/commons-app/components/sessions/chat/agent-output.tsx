"use client";

import type React from "react";

import { useEffect, useMemo, useState } from "react";
import { CodeView } from "@/components/code/code-view";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { messageTime } from "@/lib/short-time";
import { spokenReply } from "@/lib/voice-transcript";
import { messageText } from "@/lib/message-text";
import { displayActivity } from "@/lib/artifact-activity";
import { ChatSources } from "./chat-sources";
import { chatControls, type RegisterDraft } from "@/lib/chat-controls";
import { SetupRoutines } from "@/components/agents/setup/routines";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import type { StreamActivity } from "@/context/AgentContext";
import {
  AppChatCard,
  collectCommonsAppWidgets,
  type AppChatResponse,
} from "@/components/plugins/app-chat-card";
import { MiniComputer } from "@/components/computers/mini-computer";
import { BrowserCheckView } from "@/components/computers/browser-check-view";
import { useBrowserCheck } from "@/stores/browser-check-store";
import dynamic from "next/dynamic";
import { connectorSetups } from "@/lib/tools/connector-setup";
import { ConnectorReview, reviewIds } from "./connector-review";
import { collectResourceApprovals, ResourceApprovalCard } from "@/components/computers/resource-approval-card";
import type { AgentComputer } from "@/components/computers/computer-types";
import { DesignDownloads } from "@/components/design/design-downloads";
import { designKind } from "@/lib/artifacts";
import { useChatScreen } from "@/components/agents/chat-workspace";
import { ArtifactCard } from "@/components/artifacts/artifact-card";
import { collectEntityRefs, EntityCard } from "./entity-cards";
import { collectVideoEmbeds, VideoEmbedCard } from "./link-embeds";
import { useRouter } from "next/navigation";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { artifactKind, collectArtifactRefs, type ArtifactRef } from "@/lib/artifacts";
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  CircleDashed,
  Copy,
  FileText,
  Monitor,
  Wrench,
} from "lucide-react";

import { resultEvents } from "@/components/calendar/result-events";
import { ResultCalendar } from "@/components/calendar/result-calendar";

const ConnectorSetupCard = dynamic(() => import("@/components/tools/management/tools-management-view").then(m => m.ConnectorSetupCard));

interface ToolCall {
  name: string;
  args: any;
  result?: any;
  status?: "success" | "error" | string;
  timestamp?: string;
}

/** A picture, clip or recording the agent made, shown in the chat. */
function MediaArtifact({ artifact, localConversationId, onOpen }: { artifact: ArtifactRef; localConversationId?: string; onOpen: (artifact: ArtifactRef) => void }) {
  const [source, setSource] = useState<string | null>(null);
  const kind = artifactKind(artifact);
  useEffect(() => {
    let active = true;
    const load = localConversationId !== undefined
      ? localConversationId
        ? window.agentCommonsLocal?.getArtifactPreview(localConversationId, artifact.fileId)
        : undefined
      : desktopApiFetch(`/api/library/${encodeURIComponent(artifact.fileId)}/preview`, { cache: "no-store" })
          .then((response) => (response.ok ? response.json() : null))
          .then((body) => (body?.data ?? body)?.inline?.url ?? null);
    void load?.then((url) => { if (active) setSource(url); }).catch(() => undefined);
    return () => { active = false; };
  }, [localConversationId, artifact.fileId]);
  const failed = () => setSource(null);
  return <div className="max-w-[28rem] space-y-2">
    {source && kind === "image" && <button type="button" onClick={() => onOpen(artifact)} aria-label={`Open ${artifact.name || "picture"}`} className="block overflow-hidden rounded-xl border border-border bg-muted"><img src={source} alt={artifact.name || "Generated image"} onError={failed} className="max-h-80 w-full object-contain" /></button>}
    {source && kind === "video" && <video controls playsInline preload="metadata" src={source} onError={failed} className="max-h-80 w-full rounded-xl border border-border bg-muted" aria-label={artifact.name || "Generated video"} />}
    {source && kind === "audio" && <audio controls preload="metadata" src={source} onError={failed} className="w-full" aria-label={artifact.name || "Generated audio"} />}
    <ArtifactCard artifact={artifact} onOpen={onOpen} previewUrl={source} />
  </div>;
}

interface AgentCall {
  agentId: string;
  message: string;
  response?: any;
  sessionId?: string;
}

interface AgentOutputProps {
  content: string;
  metadata?: {
    voiceCallId?: string;
    activity?: StreamActivity[];
    durationMs?: number;
    toolCalls?: ToolCall[];
    agentCalls?: AgentCall[];
    artifacts?: ArtifactRef[];
    localConversationId?: string;
  };
  className?: string;
  isStreaming?: boolean;
  /** The agent's persistent computer, used by the inline mini computer window. */
  computer?: AgentComputer | null;
  /** Agent identity for the small header above the response. */
  agentId?: string;
  agentName?: string | null;
  agentAvatar?: string | null;
  /**
   * Show the agent identity row above this message. The caller sets it on the
   * first agent message after a user turn, so consecutive agent messages
   * don't repeat the avatar.
   */
  showAgentHeader?: boolean;
  /** When this turn's reply finished; shown quietly beside the agent's name. */
  respondedAt?: string | null;
  onOpenArtifact?: (artifact: ArtifactRef) => void;
  artifacts?: ArtifactRef[];
  sessionId?: string;
  /** Receives a response from a Commons app an agent showed in this turn. */
  onAppRespond?: (response: AppChatResponse) => void;
  onResourcesApproved?: () => void;
  registerDraft?: RegisterDraft;
}

export default function AgentOutput({
  content: rawContent,
  metadata,
  className,
  isStreaming,
  computer,
  agentId,
  agentName,
  agentAvatar,
  showAgentHeader = false,
  respondedAt,
  onOpenArtifact,
  artifacts,
  sessionId,
  onAppRespond,
  onResourcesApproved,
  registerDraft,
}: AgentOutputProps) {
  // Replies may arrive as content blocks; render their text, never crash.
  const text = messageText(rawContent);
  const content = metadata?.voiceCallId ? spokenReply(text) : text;
  const checkId = metadata?.activity?.findLast(a => a.stage === "browser_check")?.payload?.checkId ??
    metadata?.toolCalls?.findLast(c => c.name === "testCodeProject")?.result?.checkId;
  const check = useBrowserCheck(agentId, checkId);
  const computerToolCalls = getComputerToolCalls(metadata?.toolCalls ?? []);
  const activities = normalizeActivities(
    metadata?.activity?.filter(a => a.stage !== "browser_check" && (a.toolName !== "showInChat" || a.status !== "completed")),
    metadata?.toolCalls?.filter(call => call.name !== "showInChat" || call.status === "error"),
  ).map(displayActivity);
  const computerActivities = activities.filter(
    (activity) => activity.kind === "computer",
  );
  const hasComputerUse =
    computerActivities.length > 0 || computerToolCalls.length > 0;
  const durationMs = metadata?.durationMs;
  const completed = useMemo(() => [
    ...(metadata?.toolCalls ?? []),
    ...(metadata?.activity ?? []).filter(a => a.status === "completed" && a.toolName)
      .map(a => ({ name: a.toolName!, result: a.payload?.output ?? a.payload?.result ?? ("result" in a ? a.result : undefined), status: "success" })),
  ], [metadata?.activity, metadata?.toolCalls]);
  const hasHistory = !!agentId && completed.some(call => {
    if (!["showInChat", "listUserChats", "readUserChat", "listProjectChats", "readProjectChat"].includes(call.name) || call.status === "error") return false;
    const access = (call.result as { historyAccess?: { agentId: string; sessionId: string } } | undefined)?.historyAccess;
    return access?.agentId === agentId && (!sessionId || access.sessionId === sessionId);
  });
  const screen = useChatScreen();
  const controls = chatControls(completed, agentId, sessionId);
  const generatedArtifacts = useMemo(
    () =>
      [...(artifacts ?? []), ...(metadata?.artifacts ?? []), ...collectArtifactRefs(
        completed.filter(call => call.status !== "error" && (isArtifactCreationTool(call.name) || call.name === "searchLibraryArtifacts"))
          .map((call) => call.result),
      )].filter((artifact, index, all) => all.findIndex((candidate) => candidate.fileId === artifact.fileId) === index),
    [artifacts, metadata?.artifacts, completed],
  );

  const router = useRouter();
  const { mode } = useWorkspaceMode();
  const setups = connectorSetups(completed.filter(c => (c.name === "prepareConnector" || c.name === "showInChat") && c.status !== "error").map(c => c.result));
  const connectorReviews = reviewIds([
    ...(metadata?.toolCalls ?? []).map((call) => call.result),
    ...(metadata?.activity ?? []).map((activity) => activity.payload?.output ?? activity.payload?.result ?? (activity as any).result),
  ]);
  const resourceApprovals = collectResourceApprovals([
    ...(metadata?.toolCalls ?? []).map((call) => call.result),
    ...(metadata?.activity ?? []).map((activity) => (activity as any).result),
  ]);
  const calendarItems = useMemo(() => resultEvents([
    ...(metadata?.toolCalls ?? []).filter(call => call.status !== "error").map(call => call.result),
    ...(metadata?.activity ?? []).filter(a => a.status === "completed" && a.toolName)
      .map(a => a.payload?.output ?? a.payload?.result),
  ]), [metadata?.activity, metadata?.toolCalls]);
  const entities = useMemo(
    () =>
      collectEntityRefs([
        ...(metadata?.toolCalls ?? []),
        ...(metadata?.activity ?? [])
          .filter((activity) => activity.status === "completed" && activity.toolName)
          .map((activity) => ({
            name: activity.toolName,
            args: activity.payload?.args,
            result: activity.payload?.output ?? activity.payload?.result,
          })),
      ]),
    [metadata?.activity, metadata?.toolCalls],
  );
  // Video links play in place; Local mode has no network, so they stay links.
  const embeds = useMemo(
    () => (isStreaming || mode === "private-local" ? [] : collectVideoEmbeds(content)),
    [content, isStreaming, mode],
  );

  const appWidgets = useMemo(
    () =>
      collectCommonsAppWidgets([
        ...(metadata?.toolCalls ?? [])
          .filter((call) => call.name === "showCommonsApp")
          .map((call) => call.result),
        ...(metadata?.activity ?? [])
          .filter(
            (activity) =>
              activity.toolName === "showCommonsApp" &&
              activity.status === "completed",
          )
          .map((activity) => activity.payload?.output),
      ]),
    [metadata?.activity, metadata?.toolCalls],
  );

  if (
    !content &&
    !isStreaming &&
    computerToolCalls.length === 0 &&
    activities.length === 0 &&
    generatedArtifacts.length === 0 &&
    calendarItems.length === 0 &&
    entities.length === 0
    && !hasHistory && controls.length === 0 && setups.length === 0 && connectorReviews.length === 0
    && resourceApprovals.length === 0
  ) {
    return (
      <div
        className={cn(
          "post-content prose prose-sm md:prose-base lg:prose-lg dark:prose-invert",
          className,
        )}
      ></div>
    );
  }

  return (
    <div className={cn("prose dark:prose-invert max-w-none my-3", className)}>
      {showAgentHeader && (
        <div className="not-prose mb-2 flex items-center gap-2">
          <AgentAvatar agentId={agentId} live={!!isStreaming} name={agentName} src={agentAvatar} size={20} />
          {agentName && (
            <span className="text-xs text-muted-foreground">{agentName}</span>
          )}
          {respondedAt && messageTime(respondedAt) && (
            <time
              dateTime={respondedAt}
              title={new Date(respondedAt).toLocaleString()}
              className="text-[11px] text-muted-foreground/60"
            >
              {messageTime(respondedAt)}
            </time>
          )}
        </div>
      )}
      <div>
        <div className="min-w-0">
          <ActivityTimeline
            activities={activities}
            durationMs={durationMs}
            isStreaming={Boolean(isStreaming)}
            hasContent={Boolean(content)}
          />
          {mode !== "private-local" && !isStreaming && resourceApprovals.map((change) => <ResourceApprovalCard key={change.changeId} change={change} onApproved={onResourcesApproved} />)}
          {check ? <BrowserCheckView key={check.id} check={check} /> : hasComputerUse && (
            <MiniComputer
              activities={computerActivities}
              toolCalls={computerToolCalls}
              computer={computer}
              live={Boolean(isStreaming)}
            />
          )}
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeRaw]}
            components={{
              h1: ({ node, ...props }) => (
                <h1
                  className="text-2xl font-bold mt-4 mb-2 pb-1 border-b"
                  {...props}
                />
              ),
              h2: ({ node, ...props }) => (
                <h2 className="text-xl font-bold mt-3 mb-2" {...props} />
              ),
              h3: ({ node, ...props }) => (
                <h3 className="text-lg font-bold mt-2 mb-1" {...props} />
              ),
              h4: ({ node, ...props }) => (
                <h4 className=" font-bold mt-2 mb-1" {...props} />
              ),
              p: ({ node, ...props }) => (
                <p className="text-sm my-2 leading-relaxed" {...props} />
              ),
              ul: ({ node, ...props }) => (
                <ul className="text-sm my-2 ml-1 list-disc" {...props} />
              ),
              ol: ({ node, ...props }) => (
                <ol className="text-sm my-2 ml-1 list-decimal" {...props} />
              ),
              li: ({ node, ...props }) => (
                <li className="text-sm my-1" {...props} />
              ),
              blockquote: ({ node, ...props }) => (
                <blockquote
                  className="text-sm border-l-4 border-muted pl-4 italic my-4"
                  {...props}
                />
              ),
              pre: ({ children }) => <>{children}</>,
              code({
                inline,
                className,
                children,
                ...props
              }: {
                inline?: boolean;
                className?: string;
                children?: React.ReactNode;
              }) {
                const match = /language-(\w+)/.exec(className || "");
                const language = match ? match[1] : "";
                const isExecutable =
                  language === "js" ||
                  language === "javascript" ||
                  language === "typescript";

                return !inline && (match || String(children).includes("\n")) ? (
                  <CodeBlock
                    language={language}
                    code={String(children).replace(/\n$/, "")}
                  >
                    {/* {isExecutable && (
                      <div
                        ref={codeExecutorRef}
                        className="mt-2 p-4 bg-muted rounded-md font-mono text-sm"
                        data-code-output="true"
                      >
                        <div className="text-muted-foreground">
                          Output will appear here when you run the code
                        </div>
                      </div>
                    )} */}
                  </CodeBlock>
                ) : (
                  <code className="rounded text-sm font-mono " {...props}>
                    {children}
                  </code>
                );
              },
              img({ node, ...props }) {
                return (
                  <img
                    className="rounded-md my-6 max-w-full h-auto"
                    {...props}
                    loading="lazy"
                  />
                );
              },
              a({ node, href, ...props }) {
                const internal = internalPath(href);
                if (internal) {
                  return (
                    <a
                      {...props}
                      href={internal}
                      className="text-primary underline underline-offset-4 transition-colors hover:text-primary/80"
                      onClick={(event) => {
                        event.preventDefault();
                        router.push(internal);
                      }}
                    />
                  );
                }
                return (
                  <a
                    className="text-primary underline underline-offset-4 hover:text-primary/80 transition-colors"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={href}
                    {...props}
                  />
                );
              },
              table({ node, ...props }) {
                return (
                  <div className="my-6 overflow-x-auto">
                    <table className="border-collapse w-full" {...props} />
                  </div>
                );
              },
              th({ node, ...props }) {
                return (
                  <th
                    className="border border-border px-4 py-2 bg-muted font-bold text-left"
                    {...props}
                  />
                );
              },
              td({ node, ...props }) {
                return (
                  <td className="border border-border px-4 py-2" {...props} />
                );
              },
            }}
          >
            {content}
          </ReactMarkdown>
          {mode !== "private-local" && !isStreaming && agentId && hasHistory && <ChatSources key={agentId} agentId={agentId} />}
          {mode !== "private-local" && !isStreaming && controls.map(({ view, draft, agentId, sessionId }) => (
            <div className="not-prose my-2 text-left" key={draft?.id ?? view}>
              <SetupRoutines inline={view} agentId={agentId} sessionId={sessionId} local={false}
                onAnswer={() => {}} suggestions={draft ? [draft] : []} register={registerDraft} />
            </div>
          ))}
          {mode !== "private-local" && !isStreaming && setups.map(setup => (
            <ConnectorSetupCard key={setup.catalogId + (setup.agentId ?? agentId)} {...setup} agentId={setup.agentId ?? agentId} sessionId={sessionId} />
          ))}
          {mode !== "private-local" && !isStreaming && connectorReviews.map((id) => <ConnectorReview key={id} id={id} />)}
          {!isStreaming && <ResultCalendar events={calendarItems} />}
          {entities.map((entity) => (
            <EntityCard key={entity.key} entity={entity} />
          ))}
          {embeds.map((embed) => (
            <VideoEmbedCard key={embed.key} embed={embed} />
          ))}
          {appWidgets.map((widget) => (
            <AppChatCard
              key={widget.widgetId}
              widget={widget}
              sessionId={sessionId}
              onRespond={onAppRespond}
            />
          ))}
          <DesignDownloads calls={completed} />
          {onOpenArtifact && generatedArtifacts.length > 0 && (
            <div className="not-prose mt-3 grid gap-2">
              {generatedArtifacts.map((artifact) => ["image", "video", "audio", "music"].includes(artifactKind(artifact)) ? (
                <MediaArtifact key={artifact.fileId} artifact={artifact} localConversationId={mode === "private-local" ? metadata?.localConversationId || sessionId || "" : undefined} onOpen={onOpenArtifact} />
              ) : <ArtifactCard key={artifact.fileId} artifact={artifact}
                  onOpen={screen && mode !== "private-local" && designKind(artifact.name)
                    ? (item) => screen.openDesign(item.fileId) : onOpenArtifact} />)}
            </div>
          )}
          {isStreaming && Boolean(content) && (
            <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-indigo-400 align-middle" />
          )}
        </div>
      </div>
    </div>
  );
}

const COMMONS_HOSTS = new Set(["agentcommons.io", "www.agentcommons.io", "staging.agentcommons.io"]);

/**
 * Links to Commons pages open inside the app (also in the desktop app, where
 * a browser tab would leave the workspace).
 */
function internalPath(href?: string) {
  if (!href) return null;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const url = new URL(href);
    const sameOrigin = typeof window !== "undefined" && url.origin === window.location.origin;
    if (!sameOrigin && !COMMONS_HOSTS.has(url.hostname)) return null;
    if (!/^\/(?:studio|sessions|projects|knowledge|library|apps|settings|spaces|logs)(?:\/|$|\?)/.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

function isArtifactCreationTool(name: string) {
  return (
    /^(create.*File|generate(Image|Media)|editMedia|save.*ToLibrary)$/i.test(name) ||
    name === "publishCodeProject" || name === "designArtifact"
  );
}

function ActivityTimeline({
  activities,
  durationMs,
  isStreaming,
  hasContent,
}: {
  activities: StreamActivity[];
  durationMs?: number;
  isStreaming: boolean;
  hasContent: boolean;
}) {
  const visible = activities.filter((activity) => !isRoutineActivity(activity));

  if (isStreaming) {
    const running = visible.some((activity) => activity.status === "running");
    // Model is working with nothing on screen yet — show the shimmer line.
    const thinking = !hasContent && !running;
    if (!visible.length) {
      return thinking ? (
        <div className="not-prose mb-3">
          <span className="text-shimmer text-[13px] leading-5">Thinking…</span>
        </div>
      ) : null;
    }
    return <StreamingSteps activities={visible} thinking={thinking} />;
  }

  // A plain reply with no real steps gets no chrome at all.
  if (!visible.length) return null;
  return (
    <CompletedActivitySummary activities={visible} durationMs={durationMs} />
  );
}

/** The live summary and individual tool details have independent controls. */
function StreamingSteps({ activities, thinking }: { activities: StreamActivity[]; thinking: boolean }) {
  const [open, setOpen] = useState(false);
  const current = thinking ? undefined : [...activities].reverse().find((activity) => activity.status === "running") ?? activities[activities.length - 1];
  const Icon = current ? iconForActivity(current) : CircleDashed;
  const running = !current || current.status === "running";
  return <div className="not-prose mb-3">
    <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
      className="flex w-full items-center gap-2.5 text-left" title={open ? "Hide steps" : "Show all steps"}>
      <Icon className={cn("h-3.5 w-3.5 shrink-0", current?.status === "failed" ? "text-red-500" : "text-muted-foreground/70")} />
      <span className={cn("min-w-0 flex-1 truncate text-[13px] leading-5", running ? "text-shimmer" : "text-muted-foreground")}>
        {current?.title ?? "Thinking…"}{current?.detail && <span className={running ? undefined : "text-muted-foreground/60"}> · {current.detail}</span>}
      </span>
      <ChevronDown className={cn("h-3 w-3 shrink-0 text-muted-foreground/60 transition-transform", open && "rotate-180")} />
    </button>
    {open && <div className="mt-2.5 max-h-80 overflow-y-auto overscroll-contain"><ActivityList activities={activities} thinking={thinking} /></div>}
  </div>;
}

function CompletedActivitySummary({
  activities,
  durationMs,
}: {
  activities: StreamActivity[];
  durationMs?: number;
}) {
  const [open, setOpen] = useState(false);
  const label = `Worked for ${formatDuration(durationMs, activities)}`;
  const visible = activities;
  return (
    <div className="not-prose mb-3">
      <button
        type="button"
        className="group inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{label}</span>
        <ChevronDown
          className={cn(
            "h-3 w-3 text-muted-foreground/60 transition-transform group-hover:text-foreground",
            open && "rotate-180",
          )}
        />
      </button>
      {open && visible.length > 0 && (
        <div className="mt-2.5 max-h-80 overflow-y-auto overscroll-contain">
          <ActivityList activities={visible} />
        </div>
      )}
    </div>
  );
}

/**
 * Minimal vertical timeline: small muted icons joined by a hairline, one
 * quiet line of text per step. The in-flight step shimmers; nothing else
 * carries color except a failed step's icon.
 */
function ActivityList({
  activities,
  thinking = false,
}: {
  activities: StreamActivity[];
  thinking?: boolean;
}) {
  const rows: Array<{ key: string; activity?: StreamActivity }> =
    activities.map((activity) => ({ key: activity.id, activity }));
  if (thinking) rows.push({ key: "thinking" });

  return (
    <div>
      {rows.map(({ key, activity }, index) => {
        const isLast = index === rows.length - 1;
        const Icon = activity ? iconForActivity(activity) : CircleDashed;
        const running = !activity || activity.status === "running";
        return (
          <div key={key} className="flex gap-2.5">
            <div className="flex flex-col items-center">
              <Icon
                className={cn(
                  "mt-[3px] h-3.5 w-3.5 shrink-0",
                  activity?.status === "failed"
                    ? "text-red-500"
                    : "text-muted-foreground/70",
                )}
              />
              {!isLast && <span className="mt-1 w-px flex-1 bg-border" />}
            </div>
            <div className={cn("min-w-0 flex-1", !isLast && "pb-2")}>
              <ActivityEntry activity={activity} running={running} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ActivityEntry({ activity, running }: { activity?: StreamActivity; running: boolean }) {
  const label = <span className={cn("min-w-0 flex-1 truncate text-[13px] leading-5", running ? "text-shimmer" : "text-muted-foreground")}>
    {activity?.title ?? "Thinking…"}{activity?.detail && <span className={running ? undefined : "text-muted-foreground/60"}> · {activity.detail}</span>}
  </span>;
  const payload = activity?.payload;
  const hasDetails = Boolean(activity?.detail || payload);
  if (!hasDetails) return <span className="flex">{label}</span>;
  const format = (value: unknown) => {
    if (typeof value === 'string') return value;
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
  };
  const blocks = [
    { label: 'Arguments', value: payload?.args },
    { label: activity?.status === 'failed' ? 'Error or result' : 'Result', value: payload?.output ?? payload?.result ?? payload?.error },
    ...(!payload || (payload.args === undefined && payload.output === undefined && payload.result === undefined && payload.error === undefined) ? [{ label: 'Details', value: payload ?? activity?.detail }] : []),
  ].filter((block) => block.value !== undefined);
  return <details className="group min-w-0">
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
      {label}<ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground/60 transition-transform group-open:rotate-180" />
    </summary>
    <div className="my-2 space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-xs">
      {blocks.map((block) => <div key={block.label}><p className="mb-1 font-medium text-muted-foreground">{block.label}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-foreground">{format(block.value)}</pre></div>)}
    </div>
  </details>;
}

function iconForActivity(activity: StreamActivity) {
  if (activity.status === "failed") return AlertCircle;
  if (activity.kind === "computer") return Monitor;
  if (activity.kind === "file") return FileText;
  if (activity.kind === "model") return Brain;
  if (activity.kind === "tool") return Wrench;
  return CircleDashed;
}

function isRoutineActivity(activity: StreamActivity) {
  return ["request", "agent", "session", "tools", "context", "model"].includes(
    activity.stage ?? "",
  );
}

function normalizeActivities(
  activities: StreamActivity[] | undefined,
  toolCalls: ToolCall[] | undefined,
) {
  if (Array.isArray(activities) && activities.length > 0) return activities;
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return [];
  return toolCalls.map((call, index) => {
    const result = unwrapToolResult(call.result);
    const isComputer = getComputerToolCalls([call]).length > 0;
    return {
      id: `persisted-tool:${call.name}:${index}`,
      stage: "tool",
      title: titleForToolCall(call.name, call.status ?? result?.status),
      detail: detailForToolCall(call, result),
      status: call.status === "error" || result?.error ? "failed" : "completed",
      kind: isComputer ? "computer" : "tool",
      toolName: call.name,
      timestamp: call.timestamp,
      // Mirror the live streaming payload shape ({ args, output }) so the mini
      // computer's scene builder reconstructs terminal/browser/editor faces
      // identically whether the run is streaming or reloaded from history.
      payload: { args: call.args, output: call.result },
    } satisfies StreamActivity;
  });
}

function titleForToolCall(name: string, status?: string) {
  const failed = status === "error" || status === "failed";
  if (name === "showCommonsApp") return failed ? "Could not show app" : "Showed an app";
  if (name === "workInCommons") return failed ? "Couldn’t update the view" : "Checked the screen";
  if (name === "readUserChat" || name === "listUserChats") return failed ? "Couldn’t check past chats" : "Checked past chats";
  if (name === "showInChat") return failed ? "Couldn’t open chat options" : "Showed chat options";
  if (name === "listCommonsApps") return "Checked enabled apps";
  if (name === "queryCommonsAppData") return "Read app data";
  if (name === "writeCommonsAppData") return failed ? "Could not update app data" : "Updated app data";
  if (name === "startAgentComputer")
    return failed ? "Agent computer failed" : "Agent computer ready";
  if (name === "listAgentComputers") return "Checked agent computers";
  if (name === "runComputerCommand")
    return failed ? "Terminal command failed" : "Ran terminal command";
  if (name === "readComputerFile")
    return failed ? "File read failed" : "Read computer file";
  if (name === "writeComputerFiles")
    return failed ? "File write failed" : "Updated computer files";
  if (name === "openComputerBrowser")
    return failed ? "Browser action failed" : "Updated browser";
  if (name === "testComputerBrowser")
    return failed ? "Browser tests found issues" : "Tested application";
  if (name === "createCodeProject")
    return failed ? "Project creation failed" : "Created code project";
  if (name === "writeCodeProjectFiles")
    return failed ? "Project update failed" : "Updated project files";
  if (name === "readCodeProject")
    return failed ? "Project read failed" : "Read code project";
  if (name === "publishCodeProject")
    return failed ? "Prototype build failed" : "Published prototype";
  if (name === "testCodeProject")
    return failed ? "Prototype tests found issues" : "Tested prototype";
  if (name === "exportCodeProjectToComputer")
    return failed ? "Project export failed" : "Moved project to computer";
  if (name === "readUploadedFile")
    return failed ? "File read failed" : "Read uploaded file";
  if (name === "runWorkflow")
    return failed ? "Workflow failed" : "Ran workflow";
  return failed ? `Failed ${name}` : `Used ${name}`;
}

function detailForToolCall(call: ToolCall, result: any) {
  if (call.name === "runComputerCommand")
    return call.args?.command ?? result?.command;
  if (call.name === "readComputerFile" || call.name === "readUploadedFile") {
    return result?.path ?? result?.name ?? call.args?.path ?? call.args?.fileId;
  }
  if (call.name === "writeComputerFiles")
    return call.args?.files?.map((file: any) => file.path).join(", ");
  if (
    call.name === "openComputerBrowser" ||
    call.name === "testComputerBrowser"
  )
    return result?.browser?.url ?? call.args?.url;
  if (
    ["createCodeProject", "writeCodeProjectFiles", "readCodeProject"].includes(
      call.name,
    )
  ) {
    return (
      result?.name ??
      result?.projectId ??
      call.args?.projectId ??
      call.args?.name
    );
  }
  if (["publishCodeProject", "testCodeProject"].includes(call.name)) {
    return result?.publicUrl ?? result?.url ?? call.args?.projectId;
  }
  if (call.name === "exportCodeProjectToComputer")
    return result?.directory ?? call.args?.projectId;
  if (call.name === "startAgentComputer") {
    return (
      [result?.name, result?.status].filter(Boolean).join(" · ") ||
      result?.computerId
    );
  }
  if (call.name === "runWorkflow")
    return result?.workflowId ?? call.args?.workflowId;
  return result?.error ?? call.args?.reason ?? "";
}

function formatDuration(
  durationMs: number | undefined,
  activities: StreamActivity[],
) {
  const fallbackMs = estimateDurationFromActivities(activities);
  const ms = durationMs && durationMs > 0 ? durationMs : fallbackMs;
  if (!ms || ms < 1000) return "a moment";
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return remaining ? `${minutes}m ${remaining}s` : `${minutes}m`;
}

function estimateDurationFromActivities(activities: StreamActivity[]) {
  const times = activities
    .map((activity) =>
      activity.timestamp ? new Date(activity.timestamp).getTime() : NaN,
    )
    .filter((value) => Number.isFinite(value));
  if (times.length < 2) return undefined;
  return Math.max(...times) - Math.min(...times);
}

function getComputerToolCalls(toolCalls: ToolCall[]) {
  const names = new Set([
    "startAgentComputer",
    "listAgentComputers",
    "runComputerCommand",
    "readComputerFile",
    "writeComputerFiles",
    "openComputerBrowser",
    "testComputerBrowser",
    "createCodeProject",
    "writeCodeProjectFiles",
    "readCodeProject",
    "publishCodeProject",
    "testCodeProject",
    "exportCodeProjectToComputer",
  ]);
  return toolCalls.filter((call) => names.has(call.name));
}

function unwrapToolResult(result: any) {
  if (result?.data !== undefined) return result.data;
  if (result?.toolData !== undefined) return result.toolData;
  return result ?? {};
}

interface CodeBlockProps {
  language: string;
  code: string;
  children?: React.ReactNode;
}

function CodeBlock({ language, code, children }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy code:", err);
    }
  };

  return (
    <div className="my-4 rounded-md overflow-hidden">
      <div className="flex items-center justify-between bg-muted text-muted-foreground px-4 py-2 text-xs font-mono">
        <span>{language}</span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={copyToClipboard}
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 mr-1" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3 mr-1" />
              Copy
            </>
          )}
        </Button>
      </div>
      <CodeView code={code} language={language} dark className="bg-zinc-950" />
      {children}
    </div>
  );
}
