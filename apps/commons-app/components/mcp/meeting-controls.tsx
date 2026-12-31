"use client";

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Portal } from "@radix-ui/react-tooltip";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HelpCircle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function MeetingHint({ label, children }: { label: string; children: ReactNode }) {
  const [mode, setMode] = useState<"closed" | "preview" | "open">("closed");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  function preview() {
    cancel();
    timer.current = setTimeout(() => setMode(prev => prev === "closed" ? "preview" : prev), 160);
  }
  function leave() {
    cancel();
    timer.current = setTimeout(() => setMode(prev => prev === "preview" ? "closed" : prev), 180);
  }
  return <Popover open={mode !== "closed"} onOpenChange={next => {
    cancel();
    setMode(next ? "open" : "closed");
  }}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={label} className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onPointerEnter={e => { if (e.pointerType === "mouse") preview(); }} onPointerLeave={leave}
        onFocus={e => { if (e.currentTarget.matches(":focus-visible")) preview(); }} onBlur={leave}
        onClick={e => {
          e.stopPropagation();
          if (mode === "preview") { e.preventDefault(); cancel(); setMode("open"); }
        }}>
        <HelpCircle aria-hidden className="size-3.5" strokeWidth={1.75} />
      </button>
    </PopoverTrigger>
    <PopoverContent side="top" align="center" sideOffset={3} collisionPadding={12}
      className="w-60 max-w-[calc(100vw-2rem)] rounded-xl p-3 text-xs font-normal leading-5 shadow-md"
      onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}
      onPointerEnter={cancel} onPointerLeave={leave} onEscapeKeyDown={() => setMode("closed")}>
      {children}
    </PopoverContent>
  </Popover>;
}

export function MeetingSwitch({ title, checked, onChange, disabled, hint, label = title }: {
  title: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; hint?: ReactNode; label?: string;
}) {
  return <div className="flex min-h-10 items-center justify-between gap-2">
    <span className="flex items-center gap-0.5 text-sm">{title}{hint && <MeetingHint label={"About " + title}>{hint}</MeetingHint>}</span>
    <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-9 shrink-0 items-center rounded-lg px-0.5 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
      <span className={"flex h-5 w-9 items-center rounded-full p-0.5 transition-colors " + (checked ? "bg-foreground" : "bg-muted-foreground/35")}>
        <span className={"size-4 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none " + (checked ? "translate-x-4" : "")} />
      </span>
    </button>
  </div>;
}

// A chat panel can be narrower than the viewport. Collapse the text in both
// cases. The accessible name stays on the actual button or radio input.
export function MeetingLabel({ children }: { children: string }) {
  return <span data-meeting-label className="hidden whitespace-nowrap sm:inline [@container(max-width:25rem)]:!hidden">{children}</span>;
}

export function MeetingTip({ label, children }: { label: string; children: ReactElement }) {
  const [open, setOpen] = useState(false);
  const [touch, setTouch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const iconOnly = () => !trigger.current?.querySelector<HTMLElement>("[data-meeting-label]")?.offsetWidth;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return <TooltipProvider delayDuration={300}>
    <Tooltip open={open || !!touch} onOpenChange={next => setOpen(next && iconOnly())}>
      <TooltipTrigger ref={trigger} asChild onPointerDown={event => {
        if (event.pointerType !== "touch" || !iconOnly()) return;
        // Radix handles hover and focus. Show the same name on touch without
        // delaying the control or requiring a second tap.
        clearTimeout(timer.current);
        setTouch(label);
        timer.current = setTimeout(() => setTouch(""), 1400);
      }} onPointerCancel={() => setTouch("")}>
        {children}
      </TooltipTrigger>
      <Portal>
        <TooltipContent sideOffset={5} collisionPadding={8} className="pointer-events-none z-[120] px-2 py-1 text-xs"
          onPointerDownOutside={() => setTouch("")} onEscapeKeyDown={() => setTouch("")}>
          {touch || label}
        </TooltipContent>
      </Portal>
    </Tooltip>
  </TooltipProvider>;
}

export function MeetingButton({ label, children, className, ...props }: ButtonProps & { label: string }) {
  return <MeetingTip label={label}>
    <Button type="button" size="sm" variant="outline" aria-label={label} {...props}
      className={cn("h-9 min-w-9 gap-1.5 rounded-lg px-2 text-xs sm:h-8 sm:px-2.5", className)}>
      {children}<MeetingLabel>{label}</MeetingLabel>
    </Button>
  </MeetingTip>;
}
