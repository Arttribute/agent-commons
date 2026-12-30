"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useAgents } from "@/hooks/use-agents";
import {
  Loader2,
  BarChart2,
  TrendingUp,
  Zap,
  Coins,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCredits, formatCreditsExact } from "@/lib/format-credits";

interface UsageData {
  agentId: string;
  agentName: string;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalCredits?: number;
  callCount: number;
}

/** Compact number: 7.5M, 754.6B, etc. */
function fmt(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000_000) return `${(n / 1_000_000_000_000).toFixed(1)}T`;
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/** Full value for hover tooltips. */
function exact(n: number): string {
  return n.toLocaleString();
}

function StatCard({
  label,
  value,
  title,
  icon: Icon,
}: {
  label: string;
  value: string;
  title: string;
  icon: React.ElementType;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <p
        title={title}
        className="truncate text-2xl font-semibold tabular-nums tracking-tight"
      >
        {value}
      </p>
    </div>
  );
}

export function UsageSection({ walletAddress }: { walletAddress: string }) {
  const { agents, loading: loadingAgents } = useAgents(
    walletAddress || undefined,
  );

  const [usageRows, setUsageRows] = useState<UsageData[]>([]);
  const [loading, setLoading] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [partial, setPartial] = useState(false);
  const [range, setRange] = useState<"7d" | "30d" | "all">("30d");
  const request = useRef<AbortController | null>(null);

  const fetchUsage = useCallback(async () => {
    request.current?.abort();
    if (!agents.length) {
      setUsageRows([]);
      setPartial(false);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    const from =
      range === "7d"
        ? new Date(Date.now() - 7 * 86400_000).toISOString()
        : range === "30d"
          ? new Date(Date.now() - 30 * 86400_000).toISOString()
          : undefined;

    try {
      const results = await Promise.allSettled(
        agents.map((a) => {
          const qs = from ? `?from=${encodeURIComponent(from)}` : "";
          return fetch(`/api/usage/agents/${a.agentId}${qs}`, { signal: controller.signal })
            .then(async (response) => {
              const { data } = await response.json();
              if (!response.ok || !data) throw new Error("Usage unavailable");
              return {
                agentId: a.agentId,
                agentName: a.name || a.agentId.slice(0, 12),
                totalInputTokens: Number(data.totalInputTokens),
                totalOutputTokens: Number(data.totalOutputTokens),
                totalTokens: Number(data.totalTokens),
                totalCredits: data.totalCredits == null ? undefined : Number(data.totalCredits),
                callCount: Number(data.callCount),
              };
            });
        }),
      );
      if (controller.signal.aborted) return;
      const rows: UsageData[] = results
        .filter((r) => r.status === "fulfilled")
        .map((r) => (r as PromiseFulfilledResult<UsageData>).value)
        .filter((r) => r.totalTokens > 0 || r.callCount > 0);
      rows.sort((a, b) => (b.totalCredits ?? 0) - (a.totalCredits ?? 0));
      setPartial(results.some((result) => result.status === "rejected"));
      setUsageRows(rows);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [agents, range]);

  useEffect(() => {
    fetchUsage();
    return () => request.current?.abort();
  }, [fetchUsage]);

  const totals = usageRows.reduce(
    (acc, r) => ({
      credits: acc.credits + (r.totalCredits ?? 0),
      calls: acc.calls + r.callCount,
    }),
    { credits: 0, calls: 0 },
  );

  const maxCredits = Math.max(...usageRows.map((r) => r.totalCredits ?? 0), 1);
  const known = !loading && !loadingAgents && !partial && usageRows.every((r) => r.totalCredits != null);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Usage</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Requests and credits used by each agent
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(["7d", "30d", "all"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                range === r
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {r === "all" ? "All time" : `Last ${r}`}
            </button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={fetchUsage}
            disabled={loading}
            title="Refresh"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {partial && <p role="status" className="text-sm text-muted-foreground">Some agents couldn’t load. Refresh to see the full totals.</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label="Credits used"
          value={known ? formatCredits(totals.credits) : "—"}
          title={known ? formatCreditsExact(totals.credits) : "Total unavailable"}
          icon={Coins}
        />
        <StatCard
          label="Agents used"
          value={fmt(usageRows.length)}
          title={exact(usageRows.length)}
          icon={Zap}
        />
        <StatCard
          label="Model requests"
          value={fmt(totals.calls)}
          title={exact(totals.calls)}
          icon={TrendingUp}
        />
      </div>

      {/* Per-agent table */}
      {loadingAgents || loading ? (
        <div className="flex h-32 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : usageRows.length === 0 ? (
        <div className="flex h-32 flex-col items-center justify-center gap-2">
          <BarChart2 className="h-8 w-8 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground">No usage data yet</p>
        </div>
      ) : (
        <div className="space-y-2">
          <button type="button" aria-expanded={showDetails} onClick={() => setShowDetails((show) => !show)} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
            {showDetails ? "Hide" : "Show"} token details
          </button>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">
                    Agent
                  </th>
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-muted-foreground">
                    Requests
                  </th>
                  {showDetails && <>
                    <th className="px-3 py-2.5 text-right text-xs font-medium text-muted-foreground">
                      Input
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-medium text-muted-foreground">
                      Output
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-medium text-muted-foreground">
                      Tokens
                    </th>
                  </>}
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-muted-foreground">
                    Credits
                  </th>
                  <th className="hidden w-24 px-4 py-2.5 sm:table-cell" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {usageRows.map((row) => (
                  <tr
                    key={row.agentId}
                    className="transition-colors hover:bg-muted/20"
                  >
                    <td className="px-4 py-3">
                      <p className="text-sm font-medium">{row.agentName}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {row.agentId.slice(0, 12)}…
                      </p>
                    </td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums">
                      <span title={exact(row.callCount)}>
                        {fmt(row.callCount)}
                      </span>
                    </td>
                    {showDetails && <>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-muted-foreground">
                        <span title={exact(row.totalInputTokens)}>
                          {fmt(row.totalInputTokens)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-muted-foreground">
                        <span title={exact(row.totalOutputTokens)}>
                          {fmt(row.totalOutputTokens)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right text-xs font-medium tabular-nums">
                        <span title={exact(row.totalTokens)}>
                          {fmt(row.totalTokens)}
                        </span>
                      </td>
                    </>}
                    <td className="px-3 py-3 text-right text-xs font-medium tabular-nums">
                      {row.totalCredits == null ? "—" : formatCreditsExact(row.totalCredits)}
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-foreground/70"
                          style={{
                            width: `${((row.totalCredits ?? 0) / maxCredits) * 100}%`,
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
