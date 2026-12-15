"use client";

import { useCallback, useEffect } from "react";
import type { Session } from "@agent-commons/sdk";
import type { LocalState } from "@agent-commons/desktop-contract";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { normalizePrincipalId } from "@/lib/principal-id";
import { createWorkspaceList, useWorkspaceList, WorkspaceListError } from "../use-workspace-list";

type UserSession = Pick<Session, "sessionId" | "agentId" | "createdAt" | "source" | "initiatorType"> & {
  title?: string | null;
  projectId?: string | null;
  updatedAt?: string | null;
};

function localSessions(state: LocalState): UserSession[] {
  return state.conversations.map((conversation) => ({
    sessionId: conversation.id,
    agentId: conversation.agentId,
    title: conversation.title,
    projectId: conversation.projectId ?? null,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  }));
}

const sessionLists = createWorkspaceList<UserSession>();

/** Fired when a chat is created, titled, or finishes, so lists refresh. */
export const SESSIONS_CHANGED = "commons-sessions-changed";

export function notifySessionsChanged(detail: { sessionId?: string; title?: string } = {}) {
  sessionLists.invalidate();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SESSIONS_CHANGED, { detail }));
}

export function useUserSessions(userAddress: string) {
  const { mode } = useWorkspaceMode();
  const owner = normalizePrincipalId(userAddress);
  const read = useCallback(async () => {
    if (mode === "private-local") {
      const state = await window.agentCommonsLocal?.getState();
      if (!state) throw new Error("The local Desktop provider is unavailable.");
      return localSessions(state);
    }
    const res = await fetch(`/api/sessions/user?initiatorId=${encodeURIComponent(owner)}`);
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const message = data?.error?.message || data?.error || data?.message || "Failed to fetch sessions";
      throw new WorkspaceListError(`Failed to fetch sessions (${res.status}): ${message}`, res.status);
    }
    return Array.isArray(data?.data) ? data.data as UserSession[] : [];
  }, [mode, owner]);
  const { data: sessions, setData: setSessions, loading: isLoading, refreshing: isRefreshing, error, refresh: refetch } = useWorkspaceList(
    sessionLists, owner ? `${mode}:${owner}` : undefined, read, mode === "cloud" ? SESSIONS_CHANGED : undefined,
  );

  useEffect(() => {
    if (mode !== "private-local" || !owner) return;
    return window.agentCommonsLocal?.onEvent((event) => {
      if (event.type === "state") setSessions(localSessions(event.state));
    });
  }, [mode, owner, setSessions]);

  return { sessions, setSessions, isLoading, isRefreshing, error, refetch };
}
