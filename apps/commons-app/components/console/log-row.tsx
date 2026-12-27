"use client";

import { serviceName } from "@/components/developers/services";
import { compact, money } from "@/components/developers/kit";
import { cn } from "@/lib/utils";
import { ConsoleLink } from "./context";
import { ago, duration, when } from "./ui";

export type Call = {
  requestId: string; service: string; provider: string | null; model: string | null; agentId: string | null; endUser: string | null;
  inputTokens: number; outputTokens: number; cachedTokens: number; units: number; durationMs: number | null;
  credits: number; priceUsd: number; at: string;
};
export type LogRow = {
  id: string; requestId: string; service: string; method: string; path: string; statusCode: number;
  durationMs: number; firstByteMs: number | null; responseBytes: number | null; errorType: string | null; errorMessage: string | null;
  keyId: string | null; keyName: string | null; keyPrefix: string | null; source: "standard" | "playground"; createdAt: string; calls: Call[];
};

export const modelOf = (row: LogRow) => row.calls.find((call) => call.model)?.model ?? "";
export const costOf = (row: LogRow) => {
  const usd = row.calls.reduce((sum, call) => sum + Number(call.priceUsd), 0);
  const credits = row.calls.reduce((sum, call) => sum + Number(call.credits), 0);
  return usd > 0 ? money(usd) : credits > 0 ? `${compact(credits)} credits` : "";
};
export const tokensOf = (row: LogRow) => row.calls.reduce((sum, call) => sum + call.inputTokens + call.outputTokens, 0);
/** Long IDs would push the end of the path out of sight. The full path is in the details. */
export const shortPath = (path: string) => path.replace(/([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "$1…");
export const workOf = (row: LogRow) => row.calls[0] ? serviceName(row.calls[0].service) : "";

export function Code({ value }: { value: number }) {
  const tone = value >= 500 ? "bg-red-600" : value >= 400 ? "bg-amber-500" : "bg-emerald-500";
  return <span className="relative inline-flex items-center gap-1.5 align-middle text-xs tabular-nums"><span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", tone)} />{value}<span className="sr-only">{value >= 400 ? "failed" : "succeeded"}</span></span>;
}

/** A short line for the home page. The full table is on the logs page. */
export function LogLine({ row }: { row: LogRow }) {
  return (
    <ConsoleLink href="/developers/logs" extra={{ request: row.requestId }} className="flex items-center gap-3 px-5 py-2.5 text-sm transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none">
      <Code value={row.statusCode} />
      <span className="min-w-0 flex-1 truncate font-mono text-xs"><span className="text-muted-foreground">{row.method}</span> {shortPath(row.path)}</span>
      <span className="hidden w-40 truncate text-right text-xs text-muted-foreground md:block">{modelOf(row)}</span>
      <span className="hidden w-16 text-right text-xs tabular-nums sm:block">{duration(row.durationMs)}</span>
      <time dateTime={row.createdAt} title={when(row.createdAt)} className="w-20 shrink-0 text-right text-xs text-muted-foreground">{ago(row.createdAt)}</time>
    </ConsoleLink>
  );
}
