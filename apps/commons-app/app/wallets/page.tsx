"use client";

import { AgentAvatar } from "@/components/agents/agent-avatar";

import { useAuth } from "@/context/AuthContext";
import { normalizePrincipalId } from "@/lib/principal-id";
import { DashboardSideBar } from "@/components/layout/dashboard-side-bar";
import { useAgents } from "@/hooks/use-agents";
import { useState, useEffect, useCallback } from "react";
import {
  Wallet,
  Loader2,
  Plus,
  RefreshCw,
  Copy,
  CheckCheck,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NetworkBalances } from "@/components/wallets/network-balances";

interface WalletRecord {
  id: string;
  agentId: string;
  address: string;
  chainId: string;
  isActive: boolean;
  label?: string;
  provider?: string;
  createdAt: string;
}

function AgentWalletRow({
  agent,
}: {
  agent: { agentId: string; name: string; avatar?: string | null };
}) {
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  // The list is unresolved the first time a row opens; start in loading state
  // so an empty wallet message cannot flash before the effect begins.
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const fetchWallets = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/wallets/agent/${agent.agentId}`);
      const data = await res.json();
      if (!res.ok) throw new Error("Could not load wallets. Try again.");
      const list = Array.isArray(data) ? data : data.data;
      if (!Array.isArray(list)) throw new Error("Wallet list unavailable");
      setWallets(list);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Wallet list unavailable",
      );
    } finally {
      setLoading(false);
    }
  }, [agent.agentId]);

  useEffect(() => {
    if (expanded) fetchWallets();
  }, [expanded, fetchWallets]);

  const createWallet = async () => {
    setCreating(true);
    try {
      const response = await fetch(`/api/wallets/agent/${agent.agentId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletType: "eoa",
          chainId: "84532",
          label: "Primary",
        }),
      });
      if (!response.ok) throw new Error("Could not create wallet. Try again.");
      await fetchWallets();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Wallet creation failed",
      );
    } finally {
      setCreating(false);
    }
  };

  const copyAddress = (address: string) => {
    navigator.clipboard.writeText(address);
    setCopied(address);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      {/* Agent header row */}
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 bg-card hover:bg-accent/40 transition-colors"
      >
        <div className="flex items-center gap-3">
          <AgentAvatar agentId={agent.agentId} name={agent.name} src={agent.avatar} size={32} />
          <div className="text-left">
            <p className="text-sm font-medium">{agent.name}</p>
            <p className="text-xs text-muted-foreground font-mono truncate max-w-[200px]">
              {agent.agentId}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!expanded && (
            <span className="text-xs text-muted-foreground">
              Click to manage wallets
            </span>
          )}
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
      </button>

      {/* Wallet list */}
      {expanded && (
        <div className="border-t border-border bg-background">
          {error && (
            <p role="alert" className="px-4 py-3 text-sm">
              {error} <button onClick={fetchWallets}>Retry</button>
            </p>
          )}
          {loading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            </div>
          ) : error ? null : wallets.length === 0 ? (
            <div className="px-4 py-6 flex flex-col items-center gap-3">
              <Wallet className="h-8 w-8 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground">No wallets yet</p>
              <Button size="sm" onClick={createWallet} disabled={creating}>
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                )}
                Create Wallet
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {wallets.map((w) => {
                return (
                  <div key={w.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      {/* Address + badges */}
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs text-foreground truncate max-w-[200px] sm:max-w-xs">
                          {w.address}
                        </span>
                        <button
                          onClick={() => copyAddress(w.address)}
                          className="flex-shrink-0 text-muted-foreground hover:text-foreground"
                          title="Copy address"
                        >
                          {copied === w.address ? (
                            <CheckCheck className="h-3.5 w-3.5 text-green-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      {/* Badges */}
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {w.isActive ? "Active" : "Inactive"}
                        </Badge>
                        {w.label && (
                          <Badge className="text-[10px] bg-foreground text-background">
                            {w.label}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <NetworkBalances wallet={w} />
                  </div>
                );
              })}

              {/* Create another */}
              <div className="px-4 py-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={createWallet}
                  disabled={creating}
                >
                  {creating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Plus className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Add wallet
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function WalletsPage() {
  const { authState } = useAuth();
  const userAddress = normalizePrincipalId(authState.walletAddress);
  const { agents, loading } = useAgents(userAddress || undefined);

  return (
    <div className="h-app overflow-hidden bg-page">
      <div className="flex h-app flex-col md:flex-row">
        <DashboardSideBar username={userAddress} />

        <div className="min-h-0 flex-1 min-w-0 overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border/60 bg-background">
            <div>
              <h1 className="text-lg font-medium tracking-tight">Wallets</h1>
              <p className="text-sm text-muted-foreground mt-0.5">
                Manage on-chain wallets for your agents — view balances, create
                new wallets
              </p>
            </div>
          </div>

          <div className="px-6 py-6">
            {loading ? (
              <div className="flex items-center justify-center h-40">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : agents.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-3">
                <Wallet className="h-8 w-8 text-muted-foreground/30" />
                <p className="text-sm text-muted-foreground">No agents yet</p>
                <p className="text-xs text-muted-foreground/60">
                  Create an agent first, then you can assign it a wallet
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-w-3xl">
                {agents.map((agent: any) => (
                  <AgentWalletRow
                    key={agent.agentId}
                    agent={{
                      agentId: agent.agentId,
                      avatar: agent.avatar,
                      name: agent.name || "Unnamed Agent",
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
