"use client";

import { create } from "zustand";
import { appendFrame, browserFrame, type BrowserCheck } from "@/lib/browser-checks";

// Live pictures belong to this tab. Do not persist them in message metadata,
// local storage, browser history or the voice transcript.
const useChecks = create<{ checks: BrowserCheck[] }>(() => ({ checks: [] }));
const expiry = new Map<string, ReturnType<typeof setTimeout>>();

export function receiveBrowserFrame(value: unknown, agentId: string, sessionId: string) {
  const frame = browserFrame(value, agentId);
  if (!frame) return;
  const { checks } = useChecks.getState();
  const next = appendFrame(checks, frame, sessionId);
  if (next === checks) return;
  useChecks.setState({ checks: next });
  const id = frame.checkId;
  clearTimeout(expiry.get(id));
  expiry.set(id, setTimeout(() => {
    useChecks.setState(state => ({ checks: state.checks.filter(c => c.id !== id) }));
    expiry.delete(id);
  }, 10 * 60_000));
  return frame;
}

if (typeof window !== "undefined") window.addEventListener("pagehide", () => {
  for (const timeout of expiry.values()) clearTimeout(timeout);
  expiry.clear();
  useChecks.setState({ checks: [] });
});

export function useBrowserCheck(agentId?: string, checkId?: string) {
  return useChecks(state => checkId
    ? state.checks.find(c => c.agentId === agentId && c.id === checkId)
    : undefined);
}

export function useLatestBrowserCheck(agentId: string, sessionId?: string) {
  return useChecks(state => state.checks.find(c => c.agentId === agentId && (!sessionId || c.sessionId === sessionId)));
}
