"use client";

import { useState, type ReactNode } from "react";
import { useMcpToolsForServer } from "@/hooks/use-mcp-tools";
import { ApprovalChoice, ApprovalKey, type ApprovalMode } from "@/components/tools/catalog/agent-action";
import { useMcpServers } from "@/hooks/use-mcp-servers";
import { HiggsfieldActions, mediaLabel } from "./higgsfield-actions";
import { MeetingButton } from "./meeting-controls";
import { MeetingActions, meetingLabel } from "./meeting-actions";
import { PresetAccess } from "./preset-access";
import { CreateMcpServerDialog } from "./create-mcp-server-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, X, Server, Plug, PlugZap, RefreshCw, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

import type { ToolCatalogItem } from "@/lib/tools/catalog";

interface Props {
  heading?: ReactNode;
  template?: ToolCatalogItem;
  agentId: string;
}

export function AgentMcpSection({ agentId, template, heading }: Props) {
  const { servers, loading, createServer, deleteServer, connectServer, disconnectServer, syncTools, loadServers } =
    useMcpServers({ ownerId: agentId, ownerType: "agent" });
  const { toast } = useToast();
  const [syncing, setSyncing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [setup, setSetup] = useState(false);
  const linear = template?.id === "mcp:linear";
  const media = template?.mcpTemplate?.connectionType === "higgsfield-api";
  const meeting = template?.mcpTemplate?.connectionType === "meeting-api";
  const channel = template?.mcpTemplate?.connectionType === "channel-webhook";
  const hubspot = template?.authProviderKey === "hubspot_mcp";
  const visibleServers = servers.filter((server) => channel || hubspot || media || meeting || linear
    ? server.presetId === template?.id
    : server.connectionType !== "provider-oauth" && !server.connectionType.startsWith("social-") && server.connectionType !== "channel-webhook" && server.connectionType !== "hubspot-mcp" && server.connectionType !== "meeting-api" && server.connectionType !== "higgsfield-api");
  const handleCreate = async (req: any) => {
    const server = await createServer(req);
    if (!server) throw new Error("Could not save the server. Check the HTTPS endpoint.");
    setSyncing(server.serverId);
    try {
      const connected = await connectServer(server.serverId);
      const result = connected?.connected && (hubspot || media || meeting
        ? { success: true, toolsDiscovered: connected.toolsDiscovered }
        : await syncTools(server.serverId));
      if (!result || !result.success || !result.toolsDiscovered) {
        await deleteServer(server.serverId);
        throw new Error("No tools could be verified. Check the endpoint and credentials.");
      }
      toast(media
        ? { title: "Keys saved", description: "Check a price to verify access to Higgsfield." }
        : meeting
        ? { title: "Meeting account connected", description: "Each action starts on Request." }
        : channel
        ? { title: "Channel saved", description: "No message sent. Post and reply each require approval." }
        : { title: "MCP server connected", description: `${result.toolsDiscovered} actions available.` });
    } finally {
      setSyncing(null);
    }
  };

  const handleDelete = async (serverId: string, name: string) => {
    setDeleting(serverId);
    const ok = await deleteServer(serverId);
    setDeleting(null);
    if (ok) toast({ title: "Server removed", description: name });
  };

  const handleSync = async (serverId: string) => {
    setSyncing(serverId);
    const result = await syncTools(serverId);
    setSyncing(null);
    if (result) toast({ description: `${result.toolsDiscovered} tools synced` });
  };

  const compact = !!heading && meeting;
  const canSetUp = compact && !visibleServers.length && !loading;
  return (
    <div className={compact ? "space-y-2" : "rounded-lg border border-border p-2"}>
      {compact && <div className="flex min-h-9 items-center justify-between gap-2 [container-type:inline-size]">
        {heading}
        {loading && <Loader2 aria-label="Loading connection" className="size-4 animate-spin" />}
        {canSetUp && <MeetingButton label={setup ? "Cancel" : `Connect ${template.displayName}`}
          variant={setup ? "ghost" : "outline"} aria-expanded={setup} onClick={() => setSetup(open => !open)}>
          {setup ? <X aria-hidden /> : <Plug aria-hidden />}
        </MeetingButton>}
      </div>}
      {hubspot && !loading && !visibleServers.length && (
        <div className="space-y-2 p-2">
          <p className="text-xs text-muted-foreground">
            Add this account to discover its actions. Each action starts on Request.
            Approved results can reach the model and chat history.
          </p>
          <Button type="button" size="sm" disabled={!template.oauthConnectionId || !!syncing} onClick={() => {
            void handleCreate({
              name: "HubSpot MCP", connectionType: "hubspot-mcp",
              connectionConfig: { connectionId: template.oauthConnectionId }, isPublic: false,
            }).catch(() => toast({ title: "Couldn’t load HubSpot actions. Check your account access.", variant: "destructive" }));
          }}>Add HubSpot to this agent</Button>
        </div>
      )}
      {template?.mcpTemplate && !loading && (!compact || setup) && (channel || !servers.some((server) => server.presetId === template.id)) && (
        <div className={cn("space-y-2", !compact && "p-2")}>
          {!channel && !media && !meeting && !linear && <p className="break-all text-xs text-muted-foreground">{template.mcpTemplate.url}</p>}
          {!meeting && !media && !linear && <p className="text-xs">Each action starts on Request. Change approvals after connecting.</p>}
          <PresetAccess agentId={agentId} key={agentId + template.id} template={template.mcpTemplate} disabled={Boolean(syncing)}>
            {(ready, takeConfig) => (
              <Button type="button" size="sm" disabled={!ready} onClick={() => {
                const connectionConfig = takeConfig();
                if (!connectionConfig) return;
                void handleCreate({
                  name: template.displayName,
                  connectionType: template.mcpTemplate!.connectionType,
                  connectionConfig,
                  isPublic: false,
                }).catch((error) => toast({ title: error.message, variant: "destructive" }));
              }}>
                {channel ? "Connect channel" : compact ? `Connect ${template.displayName}` : `Connect ${template.displayName} to this agent`}
              </Button>
            )}
          </PresetAccess>
        </div>
      )}
      {!hubspot && !media && !meeting && !linear && <div className="flex items-center justify-between mb-2 px-1">
        <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {channel ? "Connected channels" : "MCP Servers"}
        </h3>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={loadServers} title="Refresh">
            <RefreshCw className="h-3 w-3" />
          </Button>
          {!channel && <CreateMcpServerDialog
            onSubmit={handleCreate}
            trigger={
              <Button variant="ghost" size="icon" className="h-5 w-5" title="Add MCP server">
                <Plus className="h-3 w-3" />
              </Button>
            }
          />}
        </div>
      </div>}

      {loading ? (!compact &&
        <div className="flex items-center justify-center py-3">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      ) : !visibleServers.length && (hubspot || media || meeting || linear) ? null : !visibleServers.length && channel ? (
        <p className="px-2 text-xs text-muted-foreground">No channels connected.</p>
      ) : visibleServers.length === 0 ? (
        <div className="text-center py-3">
          <Server className="h-5 w-5 text-muted-foreground/30 mx-auto mb-1" />
          <p className="text-[11px] text-muted-foreground">No MCP servers</p>
          {!channel && <CreateMcpServerDialog
            onSubmit={handleCreate}
            trigger={
              <Button variant="ghost" size="sm" className="mt-1 h-6 text-xs">
                <Plus className="h-3 w-3 mr-1" />
                Add server
              </Button>
            }
          />}
        </div>
      ) : (
        <div className="space-y-1">
          {visibleServers.map((server) => {
            const connected = server.status === "connected";
            return (
              <div key={server.serverId}>
              <div
                className="flex items-center gap-2 px-1.5 py-1.5 rounded-md hover:bg-muted/50"
              >
                <div className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", connected ? "bg-green-500" : "bg-muted-foreground/40")} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{server.name}</p>
                  {server.toolsCount != null && (
                    <p className="text-[10px] text-muted-foreground">{server.toolsCount} tools</p>
                  )}
                </div>
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5"
                    title="Sync tools"
                    disabled={syncing === server.serverId}
                    onClick={() => handleSync(server.serverId)}
                  >
                    {syncing === server.serverId
                      ? <Loader2 className="h-3 w-3 animate-spin" />
                      : <RefreshCw className="h-3 w-3" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5"
                    title={connected ? "Disconnect" : "Connect"}
                    onClick={() => connected ? disconnectServer(server.serverId) : connectServer(server.serverId)}
                  >
                    {connected
                      ? <PlugZap className="h-3 w-3 text-green-500" />
                      : <Plug className="h-3 w-3 text-muted-foreground" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 text-destructive/60 hover:text-destructive"
                    title="Remove"
                    disabled={deleting === server.serverId}
                    onClick={() => handleDelete(server.serverId, server.name)}
                  >
                    {deleting === server.serverId
                      ? <Loader2 className="h-3 w-3 animate-spin" />
                      : <Trash2 className="h-3 w-3" />}
                  </Button>
                </div>
              </div>
              {connected && syncing !== server.serverId && <McpActions serverId={server.serverId} channel={channel} media={media} signed={server.connectionType === "provider-oauth"} privateAgentId={meeting || media || server.connectionType === "provider-oauth" ? agentId : undefined} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function McpActions({ serverId, channel, media, privateAgentId, signed }: { signed: boolean; media: boolean; serverId: string; channel: boolean; privateAgentId?: string }) {
  const { tools, loadTools, loading, error } = useMcpToolsForServer({ serverId });
  const [saving, setSaving] = useState("");
  const [failed, setFailed] = useState(false);
  const save = async (mcpToolId: string, approvalMode: ApprovalMode) => {
    setSaving(mcpToolId);
    setFailed(false);
    try {
      const res = await fetch("/api/mcp/tools", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mcpToolId, approvalMode }),
      });
      if (!res.ok || (await res.json()).approvalMode !== approvalMode) throw new Error();
      await loadTools();
    } catch {
      setFailed(true);
    } finally {
      setSaving("");
    }
  };
  return (
    <>
    {!signed && privateAgentId && tools.length > 0 && (media ? <HiggsfieldActions agentId={privateAgentId} tools={tools} /> : <MeetingActions agentId={privateAgentId} tools={tools} />)}
    <details className="my-1 px-2">
      <summary className="cursor-pointer text-xs font-medium">Action approvals</summary>
      {(failed || error) && <p role="alert" className="mt-2 text-xs text-destructive">Couldn’t update permissions. Try again.</p>}
      {loading && <Loader2 className="mt-2 size-4 animate-spin" />}
      {tools.length > 0 && (privateAgentId
        ? <p className="mt-2 text-xs text-muted-foreground">Choose Never to block an action or Request to approve each use. Automatic is unavailable here.</p>
        : <ApprovalKey />)}
      <div className="divide-y divide-border">
        {tools.map((tool) => (
          <ApprovalChoice key={tool.mcpToolId} label={signed ? tool.toolName.replace(/^ac_private_[a-z]+_/, "").replaceAll("_", " ").replace(/^./, s => s.toUpperCase()) : media ? mediaLabel(tool.toolName) : privateAgentId ? meetingLabel(tool.toolName) : channel
            ? tool.toolName.includes("_post_to_") ? "Post a message" : "Reply in a thread"
            : tool.toolName} description={signed ? undefined : tool.description?.slice(0, 180)}
            mode={tool.approvalMode ?? "request"} busy={saving === tool.mcpToolId} disabled={!!saving || loading}
            privateOnly={!!privateAgentId} automaticReason="These actions require your approval."
            sensitive onChange={(mode) => void save(tool.mcpToolId, mode)} />
        ))}
      </div>
    </details>
    </>
  );
}
