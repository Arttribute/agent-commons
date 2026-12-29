"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  ChartColumn,
  Clock,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  MessageSquareText,
  PanelsTopLeft,
  type LucideIcon,
} from "lucide-react";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { createWorkspaceList, useWorkspaceList, WorkspaceListError } from "@/hooks/use-workspace-list";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { getBrandIcon } from "@/lib/brand-icons";
import {
  capabilitySuggestions,
  fallbackSuggestions,
  normalizeSuggestions,
  type StartSuggestion,
  type SuggestionKind,
} from "@/lib/start-suggestions";

// v3: personal suggestions carry an exact source session and grounded prompt.
const CACHE_PREFIX = "commons.startSuggestions.v3.";
const FRESH_MS = 6 * 60 * 60_000;

type Cached = { signature: string; at: number; items: StartSuggestion[] };

function readCache(user: string): Cached | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + user.toLowerCase());
    const parsed = raw ? (JSON.parse(raw) as Cached) : null;
    return parsed && Array.isArray(parsed.items) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(user: string, value: Cached) {
  try {
    window.localStorage.setItem(CACHE_PREFIX + user.toLowerCase(), JSON.stringify(value));
  } catch {
    // A cache is a convenience.
  }
}

const connectedAppLists = createWorkspaceList<string>();
const suggestionRequests = new Map<string, { signature: string; request: Promise<StartSuggestion[]> }>();

async function readConnectedApps() {
  const response = await fetch("/api/connected-apps", { cache: "no-store" });
  if (!response.ok) throw new WorkspaceListError("Could not load connected apps", response.status);
  const payload = await response.json();
  const list = Array.isArray(payload?.apps) ? payload.apps : [];
  return list.flatMap((app: { connected?: boolean; name?: string }) =>
    app?.connected && typeof app.name === "string" ? [app.name] : [],
  );
}

function requestSuggestions(owner: string, signature: string, apps: string[]) {
  const pending = suggestionRequests.get(owner);
  if (pending?.signature === signature) return pending.request;
  const request = fetch("/api/sessions/suggestions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ connectedApps: apps }),
  }).then(async (response) => {
    if (!response.ok) throw new Error("Suggestions unavailable");
    const payload = await response.json();
    const items = normalizeSuggestions(payload?.data ?? payload);
    if (items.length && suggestionRequests.get(owner)?.request === request) {
      writeCache(owner, { signature, at: Date.now(), items });
    }
    return items;
  }).finally(() => {
    if (suggestionRequests.get(owner)?.request === request) suggestionRequests.delete(owner);
  });
  suggestionRequests.set(owner, { signature, request });
  return request;
}

/** Keep suggestions usable while recent chats and personalized ideas load. */
export function useStartSuggestions({
  userAddress,
  sessions,
  sessionsLoading,
}: {
  userAddress: string;
  sessions: Array<{ sessionId: string; agentId: string; title?: string | null; updatedAt?: string | null }>;
  sessionsLoading: boolean;
}) {
  const { mode } = useWorkspaceMode();
  const owner = mode === "cloud" ? userAddress : "";
  const { data: apps, refreshing: appsLoading } = useWorkspaceList(
    connectedAppLists, owner || undefined, readConnectedApps,
  );
  const [saved, setSaved] = useState<{ owner: string; items: StartSuggestion[] }>();
  const [today, setToday] = useState(() => new Date(2000, 0, 1, 12));
  useEffect(() => { setToday(new Date()); }, []);
  useEffect(() => {
    if (owner) setSaved({ owner, items: readCache(owner)?.items ?? [] });
  }, [owner]);

  const signature = useMemo(
    () => JSON.stringify([sessions.slice(0, 25).map(({ sessionId, updatedAt }) => [sessionId, updatedAt]), apps]),
    [sessions, apps],
  );

  useEffect(() => {
    if (!owner || sessionsLoading || appsLoading || !sessions.length) return;
    const cached = readCache(owner);
    if (cached?.signature === signature && Date.now() - cached.at < FRESH_MS) return;
    let active = true;
    void requestSuggestions(owner, signature, apps).then((items) => {
      if (active && items.length) setSaved({ owner, items });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [apps, appsLoading, owner, sessions.length, sessionsLoading, signature]);

  return useMemo(() => {
    if (owner && saved?.owner === owner && saved.items.length && (sessionsLoading || sessions.length)) {
      return saved.items;
    }
    return sessions.length ? fallbackSuggestions(sessions, apps, today) : capabilitySuggestions(apps, today);
  }, [apps, owner, saved, sessions, sessionsLoading, today]);
}

const KIND_ICONS: Record<SuggestionKind, LucideIcon> = {
  research: Globe,
  document: FileText,
  website: PanelsTopLeft,
  schedule: Clock,
  data: ChartColumn,
  image: ImageIcon,
  agent: Bot,
  continue: MessageSquare,
};

function SuggestionIcon({ item }: { item: StartSuggestion }) {
  const brand = item.app ? getBrandIcon(item.app) : null;
  if (brand) {
    const Brand = brand.icon;
    return <Brand size={16} color={brand.monochrome ? undefined : brand.hex} className={brand.monochrome ? "text-foreground" : undefined} />;
  }
  const Icon = (item.kind && KIND_ICONS[item.kind]) || MessageSquareText;
  return <Icon className="h-4 w-4" strokeWidth={1.75} />;
}

type SuggestionAgent = { agentId: string; name: string; avatar?: string | null };

/**
 * A quiet list of things to try. Each row shows the agent suggested to take
 * it; hovering shows the context behind it. Picking one hands it to `onPick`,
 * which fills the composer and switches to that agent.
 */
export function StartSuggestionList({
  items,
  agents = [],
  onPick,
  className,
}: {
  items: StartSuggestion[];
  agents?: SuggestionAgent[];
  onPick: (item: StartSuggestion) => void;
  className?: string;
}) {
  const router = useRouter();
  const agentById = useMemo(() => new Map(agents.map((agent) => [agent.agentId, agent])), [agents]);


  return (
    <ul className={className} aria-label="Suggestions">
      {items.map((item) => {
        const agent = item.agentId ? agentById.get(item.agentId) : undefined;
        const brand = item.app ? getBrandIcon(item.app) : null;
        const row = (
          <button
            type="button"
            onClick={() => (item.href ? router.push(item.href) : onPick(item))}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center">
              {agent ? <AgentAvatar agentId={agent.agentId} name={agent.name} src={agent.avatar} size={20} /> : <SuggestionIcon item={item} />}
            </span>
            <span className="min-w-0 flex-1 truncate">{item.text}</span>
            {agent && brand && (
              <span className="flex h-4 w-4 shrink-0 items-center justify-center opacity-80" aria-label={item.app ?? undefined}>
                <SuggestionIcon item={item} />
              </span>
            )}
          </button>
        );
        return (
          <li key={item.id}>
            {item.detail ? (
              <HoverCard openDelay={350} closeDelay={80}>
                <HoverCardTrigger asChild>{row}</HoverCardTrigger>
                <HoverCardContent
                  side="top"
                  align="start"
                  sideOffset={8}
                  className="w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-4 shadow-floating"
                >
                  <p className="text-sm leading-6 text-foreground">{item.detail}</p>
                  {agent && (
                    <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                      <AgentAvatar agentId={agent.agentId} name={agent.name} src={agent.avatar} size={18} />
                      {item.href ? `Continues your chat with ${agent.name}` : `${agent.name} will take this`}
                    </p>
                  )}
                </HoverCardContent>
              </HoverCard>
            ) : (
              row
            )}
          </li>
        );
      })}
    </ul>
  );
}
