"use client";
import { useState, useEffect, useCallback } from "react";
import type { Agent, CreateAgentParams } from "@agent-commons/sdk";
import type { LocalAgent, LocalState } from "@agent-commons/desktop-contract";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { newAgentAvatar } from "@agent-commons/agent-core/avatar";
import { normalizePrincipalId } from "@/lib/principal-id";
import { createWorkspaceList, useWorkspaceList, WorkspaceListError } from "./use-workspace-list";

const agentLists = createWorkspaceList<Agent>();
const AGENTS_CHANGED = "commons-agents-changed";

export function notifyAgentsChanged() {
  agentLists.invalidate();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AGENTS_CHANGED));
}

function fromLocalAgent(agent: LocalAgent, state: LocalState): Agent {
  return {
    agentId: agent.id,
    name: agent.name,
    owner: state.account?.userId ?? "local-workspace",
    instructions: agent.instructions,
    persona: agent.persona,
    avatar: agent.avatar,
    modelProvider: "ollama",
    modelId: agent.model || state.settings.defaultModel,
    createdAt: agent.createdAt,
    isDefault: agent.isDefault,
  };
}

export function useAgents(owner?: string) {
  const { mode } = useWorkspaceMode();
  const principal = normalizePrincipalId(owner);
  const read = useCallback(async () => {
    if (mode === "private-local") {
      const state = await window.agentCommonsLocal?.getState();
      if (!state) throw new Error("The local Desktop provider is unavailable.");
      return state.agents.map((agent) => fromLocalAgent(agent, state));
    }
    const res = await fetch(`/api/agents?owner=${encodeURIComponent(principal)}`);
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new WorkspaceListError(data?.error || "Failed to load agents", res.status);
    return Array.isArray(data?.data) ? data.data as Agent[] : [];
  }, [mode, principal]);
  const { data: agents, loading, refreshing, error, refresh, setData } = useWorkspaceList(
    agentLists, principal ? `${mode}:${principal}` : undefined, read, AGENTS_CHANGED,
  );

  useEffect(() => {
    if (mode !== "private-local" || !principal) return;
    return window.agentCommonsLocal?.onEvent((event) => {
      if (event.type === "state") setData(event.state.agents.map((agent) => fromLocalAgent(agent, event.state)));
    });
  }, [mode, principal, setData]);

  return { agents, loading, refreshing, error, refresh };
}

/** Suggest once per creation form. A list refresh must not recolor an open draft. */
export function useNewAgentAvatar(owner?: string) {
  const { agents, refreshing, error } = useAgents(owner);
  const [suggestion, setSuggestion] = useState("");
  useEffect(() => {
    if (!owner || suggestion || (refreshing && !error)) return;
    setSuggestion(newAgentAvatar(agents));
  }, [agents, error, owner, refreshing, suggestion]);
  return suggestion;
}

export function useAgent(agentId: string | undefined) {
  const { mode } = useWorkspaceMode();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!agentId) return;
    setLoading(true);
    setError(null);
    try {
      if (mode === "private-local") {
        const state = await window.agentCommonsLocal?.getState();
        setAgent(state?.agents.find((item) => item.id === agentId)
          ? fromLocalAgent(state.agents.find((item) => item.id === agentId)!, state) : null);
        return;
      }
      const res = await fetch(`/api/agents/${agentId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to fetch agent");
      setAgent(data.data ?? null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [agentId, mode]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (mode !== "private-local") return;
    return window.agentCommonsLocal?.onEvent((event) => {
      if (event.type === "state") {
        const item = event.state.agents.find((candidate) => candidate.id === agentId);
        setAgent(item ? fromLocalAgent(item, event.state) : null);
      }
    });
  }, [agentId, mode]);

  return { agent, loading, error, refresh: load };
}

export function useCreateAgent() {
  const { mode } = useWorkspaceMode();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useCallback(async (params: CreateAgentParams): Promise<Agent | null> => {
    setLoading(true);
    setError(null);
    try {
      if (mode === "private-local") {
        const bridge = window.agentCommonsLocal;
        if (!bridge) throw new Error("The local Desktop provider is unavailable.");
        const state = await bridge.saveAgent({
          name: params.name,
          instructions: params.instructions ?? "",
          model: params.modelId ?? "",
          persona: params.persona,
          avatar: params.avatar,
        });
        return fromLocalAgent(state.agents[state.agents.length - 1], state);
      }
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to create agent");
      notifyAgentsChanged();
      return data.data ?? null;
    } catch (err: any) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [mode]);

  return { create, loading, error };
}
