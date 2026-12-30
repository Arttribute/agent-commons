"use client";

import { useState } from "react";
import { useMcpToolsForServer } from "@/hooks/use-mcp-tools";
import { ApprovalChoice, ApprovalKey, type ApprovalMode } from "@/components/tools/catalog/agent-action";
import { useMcpServers } from "@/hooks/use-mcp-servers";
import { CreateMcpServerDialog } from "./create-mcp-server-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, Server, Plug, PlugZap, RefreshCw, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

import type { ToolCatalogItem } from "@/lib/tools/catalog";

interface Props {
  template?: ToolCatalogItem;
  agentId: string;
}

export function AgentMcpSection({ agentId, template }: Props) {
  const { servers, loading, createServer, deleteServer, connectServer, disconnectServer, syncTools, loadServers } =
    useMcpServers({ ownerId: agentId, ownerType: "agent" });
  const { toast } = useToast();
  const [syncing, setSyncing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const handleCreate = async (req: any) => {
    const server = await createServer(req);
    if (!server) throw new Error("Could not save the server. Check the HTTPS endpoint.");
    setSyncing(server.serverId);
    try {
      const connected = await connectServer(server.serverId);
      const result = connected?.connected && await syncTools(server.serverId);
      if (!result || !result.success || !result.toolsDiscovered) {
        await deleteServer(server.serverId);
        throw new Error("No tools could be verified. Check the endpoint and credentials.");
      }
      toast({ title: "MCP server connected", description: `${result.toolsDiscovered} actions available.` });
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

  return (
    <div className="rounded-lg border border-border p-2">
      {template?.mcpTemplate && !servers.some((server) => server.name === template.displayName) && (
        <div className="space-y-2 p-2">
          <p className="break-all text-xs text-muted-foreground">{template.mcpTemplate.url}</p>
          <p className="text-xs">Review each request before sending inputs to this server. You can change approvals after connecting.</p>
          <Button size="sm" disabled={Boolean(syncing)} onClick={() => void handleCreate({
            name: template.displayName,
            connectionType: "streamable-http",
            connectionConfig: { url: template.mcpTemplate!.url },
          }).catch((error) => toast({ title: error.message, variant: "destructive" }))}>
            Connect {template.displayName} to this agent
          </Button>
        </div>
      )}
      <div className="flex items-center justify-between mb-2 px-1">
        <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          MCP Servers
        </h3>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={loadServers} title="Refresh">
            <RefreshCw className="h-3 w-3" />
          </Button>
          <CreateMcpServerDialog
            onSubmit={handleCreate}
            trigger={
              <Button variant="ghost" size="icon" className="h-5 w-5" title="Add MCP server">
                <Plus className="h-3 w-3" />
              </Button>
            }
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-3">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      ) : servers.length === 0 ? (
        <div className="text-center py-3">
          <Server className="h-5 w-5 text-muted-foreground/30 mx-auto mb-1" />
          <p className="text-[11px] text-muted-foreground">No MCP servers</p>
          <CreateMcpServerDialog
            onSubmit={handleCreate}
            trigger={
              <Button variant="ghost" size="sm" className="mt-1 h-6 text-xs">
                <Plus className="h-3 w-3 mr-1" />
                Add server
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-1">
          {servers.map((server) => {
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
              {connected && syncing !== server.serverId && <McpActions serverId={server.serverId} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function McpActions({ serverId }: { serverId: string }) {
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
    <details className="my-1 px-2">
      <summary className="cursor-pointer text-xs font-medium">Action approvals</summary>
      {(failed || error) && <p role="alert" className="mt-2 text-xs text-destructive">Couldn’t update permissions. Try again.</p>}
      {loading && <Loader2 className="mt-2 size-4 animate-spin" />}
      {tools.length > 0 && <ApprovalKey />}
      <div className="divide-y divide-border">
        {tools.map((tool) => (
          <ApprovalChoice key={tool.mcpToolId} label={tool.toolName} description={tool.description?.slice(0, 180)}
            mode={tool.approvalMode ?? "request"} busy={saving === tool.mcpToolId} disabled={!!saving || loading}
            sensitive onChange={(mode) => void save(tool.mcpToolId, mode)} />
        ))}
      </div>
    </details>
  );
}
