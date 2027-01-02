"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronRight,
  ExternalLink,
  KeyRound,
  Loader2,
  MoreVertical,
  Pencil,
  PlugZap,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import type { Tool } from "@/types/tool";
import { startChatConnection, connectionMessage, returnedConnection } from "@/lib/chat-connection";
import { setupItem, type ToolCatalogItem } from "@/lib/tools/catalog";
import { CreateToolDialog } from "@/components/tools/create-tool-dialog";
import { EditToolDialog } from "@/components/tools/management/edit-tool-dialog";
import { ManageKeysDialog } from "@/components/tools/management/manage-keys-dialog";
import { ManagePermissionsDialog } from "@/components/tools/management/manage-permissions-dialog";
import { SocialAccount } from "@/components/tools/catalog/social-account";
import { directApp } from "@/components/mcp/direct-meetings";
import { MeetingSettings } from "@/components/mcp/meeting-settings";
import { AgentMcpSection } from "@/components/mcp/agent-mcp-section";
import { PresetAccess } from "@/components/mcp/preset-access";
import type { CreateMcpServerRequest } from "@/types/mcp";
import { McpServersView } from "@/components/mcp/mcp-servers-view";
import { canUseAction } from "@/lib/agent-setup";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { chatAccessTab, setupNames, type Setup } from "@/lib/tools/connector-setup";
import { connectorBrand } from "@/lib/brand-icons";
import { ToolIcon } from "@/components/tools/catalog/tool-icon";
import { ActionGroups, AgentAction, type ApprovalMode } from "@/components/tools/catalog/agent-action";
import { ScopePermissions } from "@/components/tools/catalog/scope-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";

interface ToolsManagementViewProps {
  userAddress: string;
}

/** One tab row. Apps = OAuth-connected services; agents/workflows have their own pages. */
const FILTERS = [
  { value: "all", label: "All" },
  { value: "apps", label: "Apps" },
  { value: "mcp", label: "MCP" },
  { value: "custom", label: "Custom" },
] as const;

type FilterValue = (typeof FILTERS)[number]["value"];

function filterOf(item: ToolCatalogItem, local: boolean): FilterValue | null {
  switch (item.category) {
    case "google_workspace":
    case "oauth":
      return "apps";
    case "mcp_api":
      return "mcp";
    case "custom":
      return "custom";
    case "system":
      return local ? "custom" : null;
    default:
      // Agents and workflows live on their own pages.
      return null;
  }
}

const sectionTitles: Record<Exclude<FilterValue, "all">, string> = {
  apps: "Apps",
  mcp: "MCP integrations",
  custom: "Custom tools",
};

function itemMatches(item: ToolCatalogItem, query: string) {
  const value = query.trim().toLowerCase();
  if (!value) return true;
  return [
    item.displayName,
    item.description,
    item.categoryLabel,
    item.connectionMode,
    item.sourceLabel,
    ...item.tags,
  ]
    .filter(Boolean)
    .some((text) => String(text).toLowerCase().includes(value));
}

function ToolRow({
  item,
  onSelect,
  onEdit,
  onDelete,
  onManageKeys,
  onManagePermissions,
}: {
  item: ToolCatalogItem;
  onSelect: (item: ToolCatalogItem) => void;
  onEdit: (tool: Tool) => void;
  onDelete: (tool: Tool) => void;
  onManageKeys: (tool: Tool) => void;
  onManagePermissions: (tool: Tool) => void;
}) {
  const customTool = item.category === "custom" ? item.tool : undefined;

  return (
    <div
      role="button"
      aria-label={item.displayName}
      data-commons-details
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(item);
        }
      }}
      className="group flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
    >
      <ToolIcon item={item} showConnected />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">
          {item.displayName}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {item.description}
        </p>
      </div>
      {customTool && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
              onClick={(event) => event.stopPropagation()}
              aria-label="Tool actions"
            >
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => onEdit(customTool)}>
              <Pencil className="h-4 w-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onManageKeys(customTool)}>
              <KeyRound className="h-4 w-4" />
              Keys
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onManagePermissions(customTool)}>
              <Users className="h-4 w-4" />
              Permissions
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => onDelete(customTool)}
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-muted-foreground" />
    </div>
  );
}

function McpQuickConnectDialog({
  item, agents, onClose, initialAgentId,
}: {
  initialAgentId?: string;
  item: ToolCatalogItem;
  agents: ToolCatalogItem[];
  onClose: () => void;
}) {
  const [agentId, setAgentId] = useState(initialAgentId ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { toast } = useToast();
  const submit = async (connectionConfig?: CreateMcpServerRequest["connectionConfig"]) => {
    if (!item.mcpTemplate || !agentId || !connectionConfig || loading) return;
    setLoading(true);
    setError("");
    let created: string | undefined;
    try {
      const response = await fetch("/api/mcp/servers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: item.displayName, description: item.description,
          ownerType: "agent", ownerId: agentId,
          connectionType: item.mcpTemplate.connectionType,
          connectionConfig,
          tags: item.tags, isPublic: false,
        }),
      });
      const server = await response.json();
      if (!response.ok || !server.serverId) throw new Error("Could not save the connection.");
      created = server.serverId;
      const endpoint = `/api/mcp/servers/${created}`;
      const connect = await fetch(`${endpoint}/connect`, { method: "POST" });
      if (!connect.ok || !(await connect.json()).connected) throw new Error("The MCP server could not connect.");
      const sync = await fetch(`${endpoint}/sync`, { method: "POST" });
      const result = await sync.json();
      if (!sync.ok || !result.success || !result.toolsDiscovered) throw new Error("No tools could be verified.");
      toast({ title: `${item.displayName} connected`, description: item.mcpTemplate.connectionType === "higgsfield-api"
        ? "Keys saved. Check a price in your agent’s Tools to verify access."
        : item.mcpTemplate.connectionType === "meeting-api"
        ? "Key saved. Try Recent meetings in your agent’s Tools to verify access."
        : item.mcpTemplate.connectionType === "channel-webhook"
        ? "Saved without sending a message. Post and reply each require approval."
        : `${result.toolsDiscovered} actions available to the selected agent.` });
      onClose();
    } catch {
      if (created) await fetch(`/api/mcp/servers/${created}`, { method: "DELETE" }).catch(() => undefined);
      setError("Could not verify this server’s tools. Check the agent’s connections and try again.");
    } finally {
      setLoading(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !loading && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Connect {item.displayName}</DialogTitle>
          <DialogDescription>{item.description}</DialogDescription>
        </DialogHeader>
        {item.mcpTemplate?.connectionType === "streamable-http" && item.id !== "mcp:linear" && <p className="break-all rounded-lg bg-muted p-3 text-xs">{item.mcpTemplate?.url}</p>}
        <Label htmlFor="mcp-agent">Choose an agent</Label>
        <select id="mcp-agent" className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm"
          value={agentId} disabled={loading} onChange={(event) => setAgentId(event.target.value)}>
          <option value="">{agents.length ? "Select an agent" : "Create an agent first"}</option>
          {agents.map(({ agent }) => agent && <option key={agent.agentId} value={agent.agentId}>{agent.name}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">New actions ask before each use. Change approvals or disconnect in the agent’s Tools settings.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {item.mcpTemplate && (
          <PresetAccess checkExisting agentId={agentId} key={item.id + agentId} template={item.mcpTemplate} disabled={!agentId || loading}>
            {(ready, takeConfig) => (
              <DialogFooter>
                <Button type="button" variant="outline" disabled={loading} onClick={onClose}>Cancel</Button>
                <Button type="button" disabled={!ready} onClick={() => void submit(takeConfig())}>
                  {loading ? "Checking tools…" : "Connect agent"}
                </Button>
              </DialogFooter>
            )}
          </PresetAccess>
        )}
      </DialogContent>
    </Dialog>
  );
}

type AgentAssignment = {
  id: string;
  toolId: string;
  isEnabled: boolean;
  approvalMode?: ApprovalMode | null;
};

function AgentApprovals({ agentId, item, onSave }: {
  agentId: string; item: ToolCatalogItem; onSave?: (saved: boolean) => void;
}) {
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/tools`;
  const [assignments, setAssignments] = useState<AgentAssignment[]>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    void fetch(endpoint, { cache: "no-store", signal: abort.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const { data } = await response.json();
      if (!Array.isArray(data)) throw new Error();
      if (!abort.signal.aborted) setAssignments(data);
    }).catch(() => {
      if (!abort.signal.aborted) setError("Couldn’t load permissions for this agent.");
    });
    return () => abort.abort();
  }, [endpoint]);

  const save = async (toolId: string, approvalMode: ApprovalMode, entry?: AgentAssignment) => {
    setError("");
    setBusy(toolId);
    onSave?.(false);
    try {
      const response = await fetch(entry ? `/api/agents/tools/${entry.id}` : endpoint, {
        method: entry ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry ? { approvalMode } : { toolId, approvalMode }),
      });
      const { data } = await response.json();
      if (!response.ok || data?.toolId !== toolId ||
          (data.isEnabled ? data.approvalMode : "never") !== approvalMode) throw new Error();
      setAssignments((list) => [...(list ?? []).filter((row) => row.toolId !== toolId), data]);
      onSave?.(true);
    } catch {
      setError("Couldn’t confirm this change. Reopen the card to check the current permission.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="divide-y divide-border">
      {error && <p role="alert" className="py-2 text-xs text-destructive">{error}</p>}
      {!assignments && !error && <Loader2 className="my-3 size-4 animate-spin" aria-label="Loading approvals" />}
      {assignments && (
        <ActionGroups item={item} tools={item.tools ?? []}>
          {(tool) => {
            const entry = assignments.find((row) => row.toolId === tool.toolId);
            return (
              <AgentAction key={tool.toolId} tool={tool} item={item} assignment={entry}
                busy={busy === tool.toolId} disabled={!!busy}
                onChange={(mode) => void save(tool.toolId, mode, entry)} />
            );
          }}
        </ActionGroups>
      )}
    </div>
  );
}

type ChatAuthorization = {
  sessionId?: string;
  authorize: (scopes: string[]) => Promise<void>;
  saveStatus: (name: string, saved: boolean) => void;
  done: () => void;
};
function AccountAndAgentAccess({ item, agents, initialAgentId, chat }: { chat?: ChatAuthorization; item: ToolCatalogItem; agents: ToolCatalogItem[]; initialAgentId?: string }) {
  const [agentId, setAgentId] = useState(initialAgentId ?? "");
  const target = chat && initialAgentId ? agents.find(row => row.agent?.agentId === initialAgentId)?.agent : undefined;
  const [tab, setTab] = useState<string>(() => chatAccessTab(item, target?.agentId));
  const [saved, setSaved] = useState(false);
  const [disabledScopes, setDisabled] = useState(item.disabledScopes ?? []);
  const approvalItem = { ...item, disabledScopes };
  const needsAccess = target && item.category === "google_workspace" &&
    item.tools?.some(tool => !canUseAction(approvalItem, tool));
  const permissionSaved = (scope: string, enabled: boolean) => {
    setDisabled(old => enabled ? old.filter(key => key !== scope) : [...new Set([...old, scope])]);
    if (target && enabled && (item.grantedScopes?.includes(scope) || item.coveredScopes?.includes(scope))) {
      setTab("agent");
    }
  };
  if (["oauth:x", "oauth:instagram"].includes(item.id)) {
    return (
      <div className="space-y-3">
        <Label htmlFor="social-agent">Agent</Label>
        <select id="social-agent" value={agentId} onChange={event => setAgentId(event.target.value)}
          className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm">
          <option value="">{agents.length ? "Select an agent" : "Create an agent first"}</option>
          {agents.map(({ agent }) => agent && <option key={agent.agentId} value={agent.agentId}>{agent.name}</option>)}
        </select>
        {agentId && <SocialAccount key={agentId} agentId={agentId} provider={item.authProviderKey!} />}
      </div>
    );
  }
  const account = <ScopePermissions item={item} onAuthorize={chat?.authorize} onPermissionSaved={target ? permissionSaved : undefined}
    returnUrl={chat?.sessionId ? "/sessions/" + chat.sessionId : initialAgentId ? `/studio/agents/${initialAgentId}?section=tools&app=${encodeURIComponent(item.id)}` : `/studio/tools?app=${encodeURIComponent(item.id)}`} title="Account permissions" />;
  const hubspot = item.authProviderKey === "hubspot_mcp" && item.status === "connected";
  if (directApp(item) || item.id === "google:meet") {
    return <div className="space-y-3">
      {account}
      {initialAgentId && <a className="text-xs font-medium underline underline-offset-2"
        href={`/studio/agents/${encodeURIComponent(initialAgentId)}?section=meetings`}>Open Meetings</a>}
    </div>;
  }
  if (!item.tools?.length && !hubspot) return account;
  return (
    <Tabs value={tab} onValueChange={setTab} className="min-w-0">
      <TabsList className="mb-2 grid w-full grid-cols-2">
        <TabsTrigger value="account">Account access</TabsTrigger>
        <TabsTrigger value="agent">Agent approvals</TabsTrigger>
      </TabsList>
      <TabsContent value="account">{account}</TabsContent>
      <TabsContent value="agent" className="space-y-2">
        {target ? (
          <div className="flex min-w-0 items-center gap-2 pt-1">
            <AgentAvatar agentId={target.agentId} name={target.name} src={target.avatar} size={30} />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{target.name}</span>
            <span role="status" className="text-xs text-muted-foreground">{saved ? "Saved" : "Only this agent"}</span>
          </div>
        ) : <>
          <Label htmlFor="approval-agent">Choose an agent</Label>
          <select id="approval-agent" value={agentId} onChange={(event) => setAgentId(event.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm">
            <option value="">{agents.length ? "Select an agent" : "Create an agent first"}</option>
            {agents.map(({ agent }) => agent && <option key={agent.agentId} value={agent.agentId}>{agent.name}</option>)}
          </select>
        </>}
        {needsAccess && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {item.pendingScopes?.length
              ? "You can save approvals now. Actions under Google review stay unavailable until verification."
              : "Some actions still need permission in Account access before this agent can use them."}
          </p>
        )}
        {agentId && (hubspot
          ? <AgentMcpSection key={agentId} agentId={agentId} template={item} />
          : <AgentApprovals key={agentId} agentId={agentId} item={approvalItem}
              onSave={target ? saved => { setSaved(saved); chat?.saveStatus(target.name, saved); } : undefined} />)}
      </TabsContent>
    </Tabs>
  );
}

function ToolDetailsDialog({
  chat,
  initialAgentId,
  item,
  agents,
  open,
  onOpenChange,
  onAction,
}: {
  chat?: ChatAuthorization;
  initialAgentId?: string;
  item: ToolCatalogItem | null;
  agents: ToolCatalogItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (item: ToolCatalogItem) => void;
}) {
  if (!item) return null;

  const isOauth = item.connectionMode === "oauth";
  const connected = item.status === "connected";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-xl grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto overscroll-contain rounded-xl p-4 sm:p-6">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <ToolIcon item={item} size="lg" showConnected />
            <div className="min-w-0">
              <DialogTitle className="truncate">{item.displayName}</DialogTitle>
              <DialogDescription className="flex items-center gap-1.5">
                {item.categoryLabel}
                <span aria-hidden>·</span>
                <span className={cn(connected && "text-emerald-600 dark:text-emerald-400")}>
                  {item.statusLabel}
                </span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="space-y-3">
          {!isOauth && <p className="text-sm text-muted-foreground">{item.description}</p>}

          {isOauth ? (
            <AccountAndAgentAccess chat={chat} key={item.id} item={item} agents={agents} initialAgentId={initialAgentId} />
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="text-xs">
                {item.connectionMode}
              </Badge>
              {item.tags.slice(0, 4).map((tag) => (
                <Badge key={tag} variant="outline" className="text-xs text-muted-foreground">
                  {tag}
                </Badge>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            {item.documentationUrl ? (
              <Button variant="ghost" size="sm" className="text-muted-foreground" asChild>
                <a href={item.documentationUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Learn more
                </a>
              </Button>
            ) : (
              <span />
            )}
            {!isOauth && item.sourceLabel !== "Private Local" && (
              <Button
                size="sm"
                variant={connected ? "outline" : "default"}
                onClick={() => onAction(item)}
                disabled={item.status === "coming_soon"}
              >
                {item.actionLabel}
              </Button>
            )}
            {chat && isOauth && <Button type="button" size="sm" onClick={chat.done}>Done</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The same Studio dialogs are mounted only after a person opens the card.
 * No account details, credentials or decisions flow back to the chat. */
export function ConnectorSetupCard({ catalogId, agentId, inboxReadPending, sessionId }: Setup & { sessionId?: string }) {
  const [notice, setNotice] = useState("");
  const noticeVersion = useRef(0);
  function acknowledge(ok: boolean) {
    if (ok) void open(true);
    else {
      noticeVersion.current++;
      setNotice("I couldn’t confirm the " + setupNames[catalogId] + " connection. You can try again here.");
    }
  }
  useEffect(() => {
    if (!sessionId) return;
    const result = returnedConnection(sessionId, agentId, catalogId);
    if (result !== undefined) acknowledge(result);
  }, [sessionId, agentId, catalogId]);
  const [state, setState] = useState<{ item: ToolCatalogItem; agents: ToolCatalogItem[] }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selection, setSelection] = useState(agentId ?? "");
  const Icon = connectorBrand(catalogId)?.icon ?? PlugZap;
  async function open(afterSignIn = false) {
    if (busy && !afterSignIn) return;
    const version = ++noticeVersion.current;
    if (afterSignIn) setNotice("Checking access…");
    setBusy(true);
    setFailed(false);
    try {
      const response = await desktopApiFetch("/api/tools/catalog", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const { items }: { items: ToolCatalogItem[] } = await response.json();
      const item = setupItem(items, catalogId);
      const agents = items.filter(row => row.agent?.agentId);
      if (!item || (!item.mcpTemplate && item.connectionMode !== "oauth") || (agentId && !agents.some(row => row.agent?.agentId === agentId))) throw new Error();
      if (version !== noticeVersion.current) return;
      if (!afterSignIn || chatAccessTab(item, agentId) === "agent") setState({ item, agents });
      if (afterSignIn) {
        const message = await connectionMessage(catalogId, agentId, item);
        if (version === noticeVersion.current) setNotice(message);
      }
    } catch {
      if (afterSignIn) setNotice("I couldn’t verify the connection. Open the card to try again.");
      else setFailed(true);
    } finally { setBusy(false); }
  }
  const close = () => setState(undefined);
  return (
    <div className="not-prose my-2">
      <Button type="button" variant="outline" disabled={busy} onClick={() => void open()} className="h-10 gap-2 rounded-xl">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Icon size={18} />}
        Set up {setupNames[catalogId]} <ChevronRight className="size-4 text-muted-foreground" />
      </Button>
      {notice && <p role="status" className="mt-2 max-w-md text-sm leading-relaxed">{notice}</p>}
      {inboxReadPending && (
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
          Gmail inbox access is awaiting Google verification. Your agent can’t read or summarize emails yet, even with a schedule.
        </p>
      )}
      {failed && <p role="alert" className="mt-1 text-xs">Check the agent and your access in <Link className="underline" href="/studio/customize/tools">Studio Tools</Link>.</p>}
      {state && (state.item.mcpTemplate
        ? <section className="mt-2 max-w-xl space-y-2 rounded-2xl border bg-background p-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <select aria-label="Choose your agent" className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-2"
                value={selection} onChange={event => setSelection(event.target.value)}>
                <option value="">{state.agents.length ? "Choose an agent" : "Create an agent first"}</option>
                {state.agents.map(({ agent }) => agent && <option key={agent.agentId} value={agent.agentId}>{agent.name}</option>)}
              </select>
              <Button type="button" size="sm" variant="ghost" onClick={close}>Done</Button>
            </div>
            {selection && state.agents.some(row => row.agent?.agentId === selection) && (catalogId === "meeting:recall"
              ? <MeetingSettings agentId={selection} template={state.item} />
              : <AgentMcpSection key={selection} agentId={selection} template={state.item} />)}
          </section>
        : <ToolDetailsDialog {...state} initialAgentId={agentId} chat={{
          sessionId,
          done: close,
          saveStatus: (name, saved) => {
            noticeVersion.current++;
            setNotice(saved ? `Saved ${setupNames[catalogId]} approvals for ${name}.` : "");
          },
          authorize: async scopes => {
            setNotice("");
            if (!sessionId) {
              setNotice("Finish this chat turn, then reopen the card to connect.");
              close();
              return;
            }
            try { await startChatConnection(state.item, sessionId, agentId, scopes, acknowledge); }
            catch { acknowledge(false); }
            close();
          },
        }} open onOpenChange={open => !open && close()} onAction={close} />)}
    </div>
  );
}

export function ToolsManagementView({ userAddress }: ToolsManagementViewProps) {
  const router = useRouter();
  const { mode } = useWorkspaceMode();
  const local = mode === "private-local";
  const { toast } = useToast();
  const [items, setItems] = useState<ToolCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<FilterValue>("all");
  const [quickConnectItem, setQuickConnectItem] = useState<ToolCatalogItem | null>(null);
  const [detailsItem, setDetailsItem] = useState<ToolCatalogItem | null>(null);

  const [showCreateTool, setShowCreateTool] = useState(false);
  const [editTool, setEditTool] = useState<Tool | null>(null);
  const [keysTool, setKeysTool] = useState<Tool | null>(null);
  const [permissionsTool, setPermissionsTool] = useState<Tool | null>(null);
  const [deleteTool, setDeleteTool] = useState<Tool | null>(null);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const response = await desktopApiFetch("/api/tools/catalog", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to load catalog");
      setItems(data.items ?? []);
      const id = new URLSearchParams(window.location.search).get("app");
      if (id && Object.hasOwn(setupNames, id) && !local) {
        const selected = setupItem(data.items ?? [], id);
        if (selected?.mcpTemplate) setQuickConnectItem(selected);
        else if (selected?.connectionMode === "oauth") setDetailsItem(selected);
        const url = new URL(window.location.href);
        url.searchParams.delete("app");
        window.history.replaceState(window.history.state, "", url);
      }
    } catch (error: any) {
      toast({
        title: "Could not load tools",
        description: error.message || "Try refreshing the catalog.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userAddress) loadCatalog();
  }, [userAddress, local]);

  const grouped = useMemo(() => {
    const groups: Record<Exclude<FilterValue, "all">, ToolCatalogItem[]> = {
      apps: [],
      mcp: [],
      custom: [],
    };
    for (const item of items) {
      if (item.setupVia && setupItem(items, item.id) !== item) continue;
      const group = filterOf(item, local);
      if (!group || group === "all") continue;
      if (!itemMatches(item, searchQuery)) continue;
      groups[group].push(item);
    }
    return groups;
  }, [items, searchQuery, local]);

  const visibleSections = (
    filter === "all"
      ? (Object.keys(sectionTitles) as Array<Exclude<FilterValue, "all">>)
      : [filter as Exclude<FilterValue, "all">]
  ).filter((section) => grouped[section].length > 0);

  const handleAction = async (item: ToolCatalogItem) => {
    if (item.connectionMode === "mcp" && item.mcpTemplate) {
      setDetailsItem(null);
      setQuickConnectItem(item);
      return;
    }

    if (item.tool?.toolId) {
      router.push(`/studio/tools/${item.tool.toolId}`);
    }
  };

  const handleSaveTool = async (updates: Partial<Tool>) => {
    if (!editTool) return;
    const response = await fetch(`/api/tools/${editTool.toolId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    if (!response.ok) throw new Error("Failed to update tool");
    await loadCatalog();
    setEditTool(null);
  };

  const handleDeleteTool = async () => {
    if (!deleteTool) return;
    try {
      const response = await fetch(`/api/tools/${deleteTool.toolId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Failed to delete tool");
      await loadCatalog();
      setDeleteTool(null);
    } catch (error: any) {
      toast({
        title: "Delete failed",
        description: error.message || "Could not delete tool.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      {/* Search + one row of filters */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search tools…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-9 pl-9"
          />
        </div>
        <Tabs value={filter} onValueChange={(value) => setFilter(value as FilterValue)}>
          <TabsList className="h-9">
            {FILTERS.map((entry) => (
              <TabsTrigger key={entry.value} value={entry.value} className="text-xs">
                {local && entry.value === "custom" ? "Local" : entry.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {loading ? (
        <div className="space-y-2 py-2">
          {[...Array(6)].map((_, index) => (
            <div key={index} className="flex items-center gap-3 px-3 py-2.5">
              <Skeleton className="h-10 w-10 rounded-xl" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3 w-72" />
              </div>
            </div>
          ))}
        </div>
      ) : visibleSections.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-14 text-center">
          <p className="text-sm font-medium">No tools found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {filter === "custom" && !searchQuery && !local
              ? "Create a custom tool to see it here."
              : "Try a broader search or a different filter."}
          </p>
          {filter === "custom" && !searchQuery && !local && (
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => setShowCreateTool(true)}
            >
              <PlugZap className="h-3.5 w-3.5" />
              Create tool
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-7">
          {visibleSections.map((section) => (
            <section key={section}>
              {(filter === "all" || visibleSections.length > 1) && (
                <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {local && section === "custom" ? "Local tools" : sectionTitles[section]}
                </p>
              )}
              <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
                {grouped[section].map((item) => (
                  <ToolRow
                    key={item.id}
                    item={item}
                    onSelect={setDetailsItem}
                    onEdit={setEditTool}
                    onDelete={setDeleteTool}
                    onManageKeys={setKeysTool}
                    onManagePermissions={setPermissionsTool}
                  />
                ))}
              </div>
            </section>
          ))}

          {/* Connected MCP servers are managed inline on the MCP view */}
          {filter === "mcp" && !local && (
            <section className="border-t border-border/70 pt-6">
              <McpServersView ownerId={userAddress} ownerType="user" />
            </section>
          )}
        </div>
      )}

      <CreateToolDialog open={showCreateTool} onOpenChange={setShowCreateTool} />

      {quickConnectItem && (
        <McpQuickConnectDialog
          item={quickConnectItem}
          agents={items.filter((row) => row.agent?.agentId)}
          onClose={() => setQuickConnectItem(null)}
        />
      )}
      <ToolDetailsDialog
        item={detailsItem}
        agents={items.filter((row) => row.agent?.agentId)}
        open={!!detailsItem}
        onOpenChange={(open) => !open && setDetailsItem(null)}
        onAction={handleAction}
      />

      <EditToolDialog
        tool={editTool}
        open={!!editTool}
        onClose={() => setEditTool(null)}
        onSave={handleSaveTool}
      />

      <ManageKeysDialog
        tool={keysTool}
        ownerId={userAddress}
        open={!!keysTool}
        onClose={() => setKeysTool(null)}
      />

      <ManagePermissionsDialog
        tool={permissionsTool}
        currentUserId={userAddress}
        open={!!permissionsTool}
        onClose={() => setPermissionsTool(null)}
      />

      <AlertDialog open={!!deleteTool} onOpenChange={() => setDeleteTool(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Tool</AlertDialogTitle>
            <AlertDialogDescription>
              Delete &quot;{deleteTool?.displayName || deleteTool?.name}&quot;? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteTool} className="bg-red-600 hover:bg-red-700">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
