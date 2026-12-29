"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import SessionsList from "@/components/sessions/sessions-list";
import { groupCopilotSessions, localCopilotSummary, type CopilotSession } from "@/lib/copilot-recents";

async function loadSessions(agentId: string, local: boolean, signal: AbortSignal): Promise<CopilotSession[]> {
  if (local) {
    const state = await window.agentCommonsLocal?.getState();
    if (!state) throw new Error("Local workspace unavailable");
    return state.conversations.filter((chat) => chat.agentId === agentId).map(localCopilotSummary);
  }
  const response = await fetch(`/api/sessions/list?agentId=${encodeURIComponent(agentId)}&activity=messages`, {
    cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("Could not load recent chats");
  const payload = await response.json();
  if (!Array.isArray(payload?.data)) throw new Error("Invalid session list");
  return payload.data;
}

export function RecentChats({ agentId, local, currentSessionId, attentionSessionIds, onSelect }: {
  agentId: string;
  local: boolean;
  currentSessionId: string;
  attentionSessionIds: string[];
  onSelect: (id: string) => Promise<void>;
}) {
  const [groups, setGroups] = useState<ReturnType<typeof groupCopilotSessions> | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    setGroups(null);
    loadSessions(agentId, local, signal).then((sessions) => {
      if (!signal.aborted) setGroups(groupCopilotSessions(sessions));
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [agentId, local, revision]);

  async function open(id: string) {
    if (opening) return;
    setOpening(true);
    setOpenFailed(false);
    try {
      await onSelect(id);
    } catch {
      setOpenFailed(true);
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="p-3" aria-busy={opening || (!groups && !failed)}>
      <div className="sticky top-0 z-10 bg-background px-2 py-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          Recent chats
          {(opening || (!groups && !failed)) && <Loader2 aria-label="Loading" className="h-4 w-4 animate-spin" />}
        </h2>
        {failed && <p role="alert" className="mt-2 text-xs">Couldn’t load recent chats.{" "}
          <button className="underline" onClick={() => setRevision((n) => n + 1)}>Try again</button>
        </p>}
        {openFailed && <p role="alert" className="mt-2 text-xs">Couldn’t open that chat. Try again or choose another.</p>}
        {groups?.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No previous chats yet.</p>}
      </div>
      {groups?.map(({ label, items }) => (
        <section key={label} aria-label={label}>
          <h3 className="px-2 pb-1 pt-3 text-xs font-medium text-muted-foreground">{label}</h3>
          <SessionsList sessions={items} currentSessionId={currentSessionId} onSelect={(id) => void open(id)}
            attentionSessionIds={attentionSessionIds} />
        </section>
      ))}
    </div>
  );
}
