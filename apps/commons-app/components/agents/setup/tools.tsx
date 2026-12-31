"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { canUseAction } from "@/lib/agent-setup";
import { ActionGroups, AgentAction, type ApprovalMode } from "@/components/tools/catalog/agent-action";
import { Input } from "@/components/ui/input";
import { BrandLogo } from "@/components/landing/brand-logo";
import { ToolIcon } from "@/components/tools/catalog/tool-icon";
import { DirectMeetingControls, directApp } from "@/components/mcp/direct-meetings";
import { GoogleMeetControls } from "@/components/mcp/google-meet";
import { ScopePermissions } from "@/components/tools/catalog/scope-permissions";
import { LocalConnectedApps } from "@/components/tools/local-connected-apps";
import { connectOAuth } from "@/lib/connect-oauth";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import type { SetupQuestionProps } from "./agent-setup-chat";
import { SetupActions } from "./actions";
import { AgentMcpSection } from "@/components/mcp/agent-mcp-section";
import { MeetingSettings } from "@/components/mcp/meeting-settings";
import { rankApps } from "@/lib/setup-drafts";

type Assignment = { id: string; toolId: string; isEnabled?: boolean; approvalMode?: ApprovalMode };
const actions = (item: ToolCatalogItem) => (item.tools?.length ? item.tools : item.tool ? [item.tool] : []);

export function SetupTools({ local, onAnswer, ...props }: SetupQuestionProps & { onToolsChange?: () => void }) {
  const [connected, setConnected] = useState(false);
  if (local)
    return (
      <>
        <LocalConnectedApps onConnectedChange={setConnected} />
        <SetupActions onAnswer={onAnswer} answer={connected ? "I’ve connected my apps." : undefined} />
      </>
    );
  return <CloudTools {...props} onAnswer={onAnswer} />;
}

function CloudTools({
  agentId,
  sessionId,
  goal = "",
  recommendations = [],
  onAnswer,
  onToolsChange,
  standalone,
}: Omit<SetupQuestionProps, "local"> & { onToolsChange?: () => void }) {
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/tools`;
  const [apps, setCatalog] = useState<ToolCatalogItem[]>([]);
  const ranked = rankApps(apps, recommendations, goal);
  const catalog = ranked.map(({ item }) => item);
  const suggested = ranked.filter(({ rank }) => Number.isFinite(rank)).slice(0, 3).map(({ item }) => item);
  const shortlist = suggested.length ? suggested : catalog.slice(0, 3);
  const [assigned, setAssigned] = useState<Assignment[]>([]);
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get("setupApp"));
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("load");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setBusy("load");
    setError("");
    try {
      const options = { cache: "no-store", signal: AbortSignal.timeout(15000) } as const;
      const [items, tools] = await Promise.all([fetch("/api/tools/catalog", options), fetch(endpoint, options)]);
      if (!items.ok || !tools.ok) throw new Error();
      const apps: ToolCatalogItem[] = (await items.json()).items;
      const list = apps
        .filter((item) => item.connectionMode === "oauth" || (item.connectionMode === "mcp" && item.mcpTemplate) || (item.category === "custom" && actions(item).length));
      if (!list.length) throw new Error();
      setCatalog(list);
      setAssigned((await tools.json()).data ?? []);
    } catch {
      setError("I couldn’t load the apps. Please try again.");
    } finally {
      setBusy("");
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  async function authorize(item: ToolCatalogItem, scopes: string[]) {
    if (!item.authProviderKey || busy) return;
    setError("");
    setBusy(item.id);
    try {
      const params = new URLSearchParams({ session: sessionId, ...(!standalone && { setup: "1" }), setupApp: item.id });
      await connectOAuth(
        item.authProviderKey,
        scopes.length ? scopes : undefined,
        item.displayName,
        `/studio/agents/${encodeURIComponent(agentId)}?${params}`
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t connect the app.");
      setBusy("");
    }
  }

  const enabled = (id: string) => assigned.find((a) => a.toolId === id && a.isEnabled !== false);
  async function setApproval(toolId: string, approvalMode: ApprovalMode) {
    if (busy) return;
    const existing = assigned.find((entry) => entry.toolId === toolId);
    setError("");
    setBusy(toolId);
    try {
      const response = await fetch(existing ? `/api/agents/tools/${encodeURIComponent(existing.id)}` : endpoint, {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(existing ? { approvalMode } : { toolId, approvalMode }),
      });
      const result = (await response.json()).data;
      if (!response.ok || result?.toolId !== toolId || (result.isEnabled !== false) === (approvalMode === "never") || (approvalMode !== "never" && result.approvalMode !== approvalMode))
        throw new Error();
      setAssigned((prev) => [...prev.filter((a) => a.toolId !== toolId), result]);
      onToolsChange?.();
    } catch {
      setError("I couldn’t update this permission. Please try again.");
    } finally {
      setBusy("");
    }
  }

  const connected = (item: ToolCatalogItem) => item.connectionMode !== "oauth" || item.status === "connected";
  const active = catalog.filter((item) =>
    actions(item).some((tool) => canUseAction(item, tool) && enabled(tool.toolId))
  );
  const more = all || Boolean(selected && !shortlist.some((item) => item.id === selected));
  const shown = more
    ? catalog.filter((item) =>
        [item.displayName, ...item.tags].join(" ").toLowerCase().includes(query.trim().toLowerCase())
      )
    : shortlist;
  const summary =
    active.length > 3
      ? `${active.length} apps`
      : active
          .map((item) => item.displayName)
          .join(", ")
          .slice(0, 180);
  const linked = catalog.find(
    (item) => item.id === selected && item.status === "connected" && !actions(item).length
  );
  const answer = summary
    ? `Use ${summary}.`
    : linked
    ? `Keep ${linked.displayName} connected to the workspace.`
    : undefined;
  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        Connect an account, then choose which actions I can take.
      </p>
      {busy === "load" ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading apps…
        </p>
      ) : (
        catalog.length > 0 && (
          <div className="max-w-xl overflow-hidden rounded-2xl border bg-card">
            {more && (
              <div className="p-2">
                <Input
                  aria-label="Find an app"
                  placeholder="Find an app"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            <div className="divide-y divide-border">
              {shown.map((item) => {
                const open = selected === item.id;
                const uses = active.includes(item);
                const tools = actions(item);
                const unavailable = ["needs_configuration", "coming_soon"].includes(item.status);
                const missing = item.oauthScopes?.some((scope) => !item.grantedScopes?.includes(scope));
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      className="flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-muted/50"
                      aria-expanded={open}
                      onClick={() => setSelected(open ? null : item.id)}
                    >
                      {item.id === "oauth:slack" ? (
                        <BrandLogo
                          name="slack-icon"
                          size={16}
                          className="size-8 shrink-0 items-center justify-center rounded-lg border bg-white"
                        />
                      ) : (
                        <ToolIcon item={item} size="sm" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.displayName}</span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        {uses && <Check className="size-3.5" />}
                        {uses
                          ? "Enabled"
                          : unavailable
                          ? item.statusLabel
                          : item.mcpTemplate ? "Manage" : connected(item)
                          ? tools.length
                            ? "Choose actions"
                            : "Connected"
                          : "Connect"}
                      </span>
                      <ChevronDown className={open ? "size-4 rotate-180" : "size-4"} />
                    </button>
                    {open && (
                      <div className="space-y-3 px-3.5 pb-4">
                        {item.id === "meeting:recall" ? <MeetingSettings agentId={agentId} template={item} /> :
                          item.mcpTemplate ? <AgentMcpSection agentId={agentId} template={item} /> :
                          item.authProviderKey === "hubspot_mcp" && connected(item) ? <AgentMcpSection agentId={agentId} template={item} /> :
                          unavailable && directApp(item) ? <DirectMeetingControls item={item} /> :
                          unavailable ? (
                          <p className="text-xs text-muted-foreground">
                            {item.setupVia
                              ? <a className="underline" href={`/studio/agents/${encodeURIComponent(agentId)}?section=tools&app=${encodeURIComponent(item.setupVia)}`}>{item.statusLabel} in the agent’s Tools</a>
                              : "This connection is currently unavailable. There are no permissions to grant yet."}
                          </p>
                        ) : (
                          <>
                            {connected(item) && (directApp(item) ? <DirectMeetingControls item={item} /> : item.id === "google:meet" ? <GoogleMeetControls item={item} /> :
                              tools.length ? (
                                <fieldset disabled={Boolean(busy)} className="min-w-0">
                                  <legend className="mb-1 text-xs text-muted-foreground">
                                    Actions for this agent
                                  </legend>
                                  <ActionGroups item={item} tools={tools}>{(tool) => (
                                    <AgentAction
                                      key={tool.toolId}
                                      tool={tool}
                                      item={item}
                                      assignment={enabled(tool.toolId)}
                                      disabled={Boolean(busy)}
                                      busy={busy === tool.toolId}
                                      onChange={(mode) => void setApproval(tool.toolId, mode)}
                                    />
                                  )}</ActionGroups>
                                </fieldset>
                              ) : (
                                <p className="text-xs text-muted-foreground">
                                  Account connected. No actions are available for this agent yet.
                                </p>
                              ))}
                            {item.authProviderKey && (!connected(item) || missing) && (
                              <ScopePermissions
                                key={item.id}
                                item={item}
                                title="Account permissions"
                                subtitle="Approve access with the provider. You’ll return to this chat."
                                returnUrl=""
                                onAuthorize={(scopes) => authorize(item, scopes)}
                              />
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {!shown.length && <p className="p-4 text-sm text-muted-foreground">No matching apps</p>}
            </div>
            {catalog.length > shortlist.length && (
              <button
                type="button"
                className="w-full border-t py-2.5 text-sm text-muted-foreground hover:bg-muted/50"
                onClick={() => {
                  setAll(!more);
                  setSelected(null);
                  setQuery("");
                }}
              >
                {more ? "Show fewer" : "More apps"}
              </button>
            )}
          </div>
        )
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Reload
          </button>
        </p>
      )}
      <SetupActions onAnswer={onAnswer} loading={busy === "load"} disabled={Boolean(busy)} answer={answer} />
    </>
  );
}
