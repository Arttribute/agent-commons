"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, CircleAlert, Loader2, Maximize2, Monitor, MousePointer2, Play } from "lucide-react";
import type { BrowserCheck, BrowserFrame } from "@/lib/browser-checks";
import { useBrowserCheck } from "@/stores/browser-check-store";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const control = "inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 disabled:pointer-events-none";

function Screen({ frame, large }: { frame: BrowserFrame; large?: boolean }) {
  return <div className={cn("flex items-center justify-center overflow-hidden bg-muted/60 p-2 [container-type:size]", large ? "min-h-0 flex-1" : "h-[clamp(9rem,29dvh,19rem)]")}>
    {frame.image ? (
      <div className="relative shrink-0 overflow-hidden rounded-md shadow-sm ring-1 ring-foreground/10">
        {/* Keep the pointer relative to the exact bitmap, including tall mobile views. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt={`${frame.name} during testing. ${frame.label}`} src={frame.image} draggable={false}
          className="block h-auto w-auto" style={{ maxHeight: "100cqh", maxWidth: "100cqw" }} />
        {frame.pointer && (
          <span aria-hidden style={{ left: `${frame.pointer.x * 100}%`, top: `${frame.pointer.y * 100}%` }} className="absolute">
            <span className="absolute -left-3 -top-3 size-6 rounded-full border-2 border-sky-500 bg-sky-300/40 ring-2 ring-white" />
            <MousePointer2 className="relative -left-0.5 -top-0.5 size-5 fill-zinc-950 text-white drop-shadow" />
          </span>
        )}
      </div>
    ) : <div className="flex items-center gap-2 px-4 text-xs text-muted-foreground">
      {frame.state === "running" && <Loader2 className="size-4 animate-spin" />}
      {frame.index === 0 ? "Starting browser…" : "Screen unavailable for this step"}
    </div>}
  </div>;
}

type Review = { id: string; agentId: string; step?: number };
const ExpandTest = createContext<((review: Review) => void) | null>(null);

// The streaming response is replaced by a saved message when the agent
// finishes. Keep the expanded screen and its playhead alive across that swap.
export function BrowserTestReview({ scope, children }: { scope: string; children: ReactNode }) {
  const [review, open] = useState<Review>();
  const check = useBrowserCheck(review?.agentId, review?.id);
  useEffect(() => { open(undefined); }, [scope]);
  return <ExpandTest.Provider value={open}>
    {children}
    {check && <Dialog open onOpenChange={visible => { if (!visible) open(undefined); }}>
      <DialogContent aria-describedby={undefined} onKeyDown={e => e.stopPropagation()}
        className="h-[86dvh] w-[96vw] max-w-6xl grid-rows-[minmax(0,1fr)] overflow-hidden p-0">
        <DialogTitle className="sr-only">Browser test for {check.frames[0].name}</DialogTitle>
        <BrowserCheckView key={check.id} check={check} panel initialStep={review?.step} />
      </DialogContent>
    </Dialog>}
  </ExpandTest.Provider>;
}

export function BrowserCheckView({ check, panel, initialStep }: { check: BrowserCheck; panel?: boolean; initialStep?: number }) {
  const [pin, setPin] = useState(initialStep);
  const expand = useContext(ExpandTest);
  const { frames } = check;
  const last = frames.length - 1;
  const latest = frames[last];
  const at = Math.min(pin ?? last, last);
  const frame = frames[at];
  const live = latest.state === "running";
  const jump = (i: number) => setPin(i >= last ? undefined : Math.max(i, 0));
  const status = live ? "Live" : latest.state === "passed" ? "Passed" : "Check failed";
  const view = (large: boolean) => (
    <div aria-label="Agent computer browser test" role="region" data-live-browser-check={live || undefined}
      className={cn("not-prose flex min-w-0 flex-col overflow-hidden bg-background text-left text-foreground",
        large ? "h-full min-h-0" : "mx-auto my-3 w-full max-w-xl rounded-xl border border-border shadow-sm")}>
      <div className={cn("flex shrink-0 items-center gap-2 border-b border-border py-1 pl-3 pr-1 text-xs", large && "min-h-12 pr-12")}>
        <Monitor className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">Agent computer</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {live ? <span className="size-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
            : latest.state === "passed" ? <Check className="size-4 text-emerald-600" /> : <CircleAlert className="size-4 text-destructive" />}
          {status}
        </span>
        {!large && expand && <button type="button" className={control} aria-label="Expand browser test" onClick={() => expand({ id: check.id, agentId: check.agentId, step: pin })}><Maximize2 className="size-4" /></button>}
      </div>
      <div className={cn("flex min-h-0 min-w-0 flex-col", large && "flex-1")}>
        <div className="flex min-w-0 items-center gap-3 px-3 py-2 text-[11px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">{frame.name}</span>
          <span className="shrink-0">{frame.viewport}</span>
        </div>
        <Screen frame={frame} large={large} />
      </div>
      <div className="shrink-0 border-t border-border px-2 pb-1">
        <div className="flex items-center gap-1 py-1 text-xs">
          <span className="min-w-0 flex-1 pl-1 leading-snug" role="status">{frame.label}</span>
          {live && pin !== undefined && <button type="button" onClick={() => jump(last)} className="flex shrink-0 items-center gap-1 rounded-md px-1 py-2 hover:bg-muted"><Play className="size-3" />Live</button>}
          <button type="button" disabled={!at} onClick={() => jump(at - 1)} className={control} aria-label="Previous test step"><ChevronLeft className="size-4" /></button>
          <span className="whitespace-nowrap tabular-nums text-muted-foreground">{at + 1} / {frames.length}</span>
          <button type="button" disabled={at === last} onClick={() => jump(at + 1)} className={control} aria-label="Next test step"><ChevronRight className="size-4" /></button>
        </div>
        {last > 0 && <input type="range" min={0} max={last} value={at} onChange={e => jump(Number(e.target.value))}
          className="mb-1 block h-3 w-full cursor-pointer appearance-none rounded-full bg-transparent accent-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-border [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground [&::-moz-range-track]:bg-border" aria-label="Review test steps" aria-valuetext={frame.label} />}
      </div>
    </div>
  );
  return view(!!panel);
}
