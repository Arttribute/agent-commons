"use client";

import { useEffect, useState } from "react";
import type { UsageAggregation, UsageEvent } from "@agent-commons/sdk";
import { creditLabel } from "@/lib/studio-pricing";
import { formatCreditsExact } from "@/lib/format-credits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Coins, TrendingUp } from "lucide-react";

type StudioEvent = UsageEvent & { credits?: number };
type StudioUsage = Omit<UsageAggregation, "events"> & { totalCredits?: number; events: StudioEvent[] };

interface CostDashboardProps {
  agentId: string;
  /** Optional ISO date strings to filter by time range */
  from?: string;
  to?: string;
}

function StatCard({
  title,
  value,
  icon,
}: {
  title: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <span className="text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
}

function EventRow({ event }: { event: StudioEvent }) {
  const date = new Date(event.createdAt).toLocaleString();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 px-3 rounded-lg hover:bg-muted/50 transition-colors text-sm">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <Badge variant="outline" className="break-all font-mono text-xs">
          {event.modelId}
        </Badge>
        <span className="text-muted-foreground truncate">{date}</span>
      </div>
      <div className="flex items-center gap-4 shrink-0 text-right">
        <span className="font-medium tabular-nums">{creditLabel(event.credits)}</span>
        {!!event.durationMs && (
          <span className="text-muted-foreground w-16">
            {event.durationMs < 1000
              ? `${event.durationMs}ms`
              : `${(event.durationMs / 1000).toFixed(1)}s`}
          </span>
        )}
        {event.isByok && (
          <Badge variant="secondary" className="text-xs">
            Your own key
          </Badge>
        )}
      </div>
    </div>
  );
}

export function CostDashboard({ agentId, from, to }: CostDashboardProps) {
  const [data, setData] = useState<StudioUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const res = await fetch(`/api/usage/agents/${agentId}?${params.toString()}`, { signal: controller.signal });
        const json = await res.json();
        if (!res.ok || !json.data) throw new Error("Usage is unavailable. Please try again.");
        if (!controller.signal.aborted) setData(json.data);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load usage data");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [agentId, from, to]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          {[...Array(2)].map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error) {
    return (
      <p className="text-sm text-destructive py-4">
        Error loading usage: {error}
      </p>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      {/* Summary stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatCard
          title="Credits used"
          value={data.totalCredits == null ? "—" : formatCreditsExact(Number(data.totalCredits))}
          icon={<Coins className="h-4 w-4" />}
        />
        <StatCard
          title="Model requests"
          value={Number(data.callCount).toLocaleString()}
          icon={<TrendingUp className="h-4 w-4" />}
        />
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Token details</summary>
        <p className="mt-2 tabular-nums">{Number(data.totalInputTokens).toLocaleString()} input · {Number(data.totalOutputTokens).toLocaleString()} output · {Number(data.totalTokens).toLocaleString()} total</p>
      </details>

      {/* Event log */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Recent requests</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {data.events.length === 0 ? (
            <p className="text-sm text-muted-foreground px-4 pb-4">
              No usage recorded yet.
            </p>
          ) : (
            <ScrollArea className="h-[320px]">
              <div className="px-2 pb-2">
                {data.events.map((event) => (
                  <EventRow key={event.eventId} event={event} />
                ))}
              </div>
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
