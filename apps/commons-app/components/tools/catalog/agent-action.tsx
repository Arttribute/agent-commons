"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import * as Alert from "@radix-ui/react-alert-dialog";
import { Button } from "@/components/ui/button";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Ban, Check, ChevronDown, CircleCheck, Hand, Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { awaitingVerification, canUseAction, effectiveActionMode, isWriteAction } from "@/lib/agent-setup";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import type { Tool } from "@/types/tool";

const choices = {
  never: { name: "Never", Icon: Ban, help: "Block this action for this agent.", tone: "text-muted-foreground" },
  request: { name: "Request", Icon: Hand, help: "Ask you in private chat before every use.", tone: "text-amber-700 dark:text-amber-400" },
  automatic: { name: "Automatic", Icon: CircleCheck, help: "Run without asking and share the result with the agent.", tone: "text-emerald-700 dark:text-emerald-400" },
} as const;

export type ApprovalMode = keyof typeof choices;
const modes = Object.keys(choices) as ApprovalMode[];

export function ApprovalKey({ privateOnly }: { privateOnly?: boolean }) {
  return (
    <div className="space-y-1.5 py-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {modes.map((value) => {
          const { Icon, name, tone } = choices[value];
          const paused = privateOnly && value === "automatic";
          return (
            <span key={value} className="inline-flex items-center gap-1.5">
              <Icon aria-hidden className={`size-3.5 ${paused ? "text-muted-foreground" : tone}`} />
              {name}{paused && " (paused)"}
            </span>
          );
        })}
      </div>
      {privateOnly && <p>Google actions require approval each time. Only you can open the result in private chat.</p>}
    </div>
  );
}

export function ApprovalChoice({ label, description, mode, busy, disabled, blocked, sensitive, privateOnly, automaticReason, blockedReason, onChange }: {
  label: string;
  description?: string | null;
  mode: ApprovalMode;
  busy: boolean;
  disabled?: boolean;
  blocked?: boolean;
  sensitive?: boolean;
  privateOnly?: boolean;
  automaticReason?: string;
  blockedReason?: string;
  onChange: (next: ApprovalMode) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const askAfterClose = useRef(false);
  const active = choices[mode];
  const displayName = label.replaceAll("_", " ");
  const unavailable = (value: ApprovalMode) =>
    (value !== "never" && blocked) || (value === "automatic" && privateOnly);

  function choose(value: string) {
    const next = modes.find((candidate) => candidate === value);
    if (!next || next === mode || busy || disabled || unavailable(next)) return;
    if (next === "automatic" && sensitive) {
      askAfterClose.current = true;
      return;
    }
    onChange(next);
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3">
      <div className="min-w-0">
        <p title={label} className="text-sm font-medium first-letter:uppercase [overflow-wrap:anywhere]">{displayName}</p>
        {description && <p className="mt-0.5 text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere]">{description}</p>}
      </div>
      <Menu.Root>
        <Menu.Trigger
          ref={trigger}
          type="button"
          aria-label={`${displayName} approval, ${active.name}`}
          aria-describedby={id}
          aria-busy={busy}
          disabled={disabled || busy}
          className="inline-flex min-h-10 w-[8.5rem] items-center gap-2 rounded-lg border border-border/80 bg-muted/50 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 data-[state=open]:bg-muted sm:min-h-9"
        >
          {busy ? <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" /> :
            <active.Icon aria-hidden className={`size-4 shrink-0 ${active.tone}`} />}
          {active.name}
          <ChevronDown aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            onCloseAutoFocus={(event) => {
              // Hand focus to Cancel only after the menu releases its focus trap.
              if (!askAfterClose.current) return;
              askAfterClose.current = false;
              event.preventDefault();
              setConfirming(true);
            }}
            align="end" sideOffset={5} collisionPadding={10} aria-label={`${displayName} approval`}
            className="z-[150] max-h-[var(--radix-dropdown-menu-content-available-height)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg">
            {label !== displayName && (
              <Menu.Label className="px-3 py-2 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{label}</Menu.Label>
            )}
            <Menu.RadioGroup value={mode} onValueChange={choose}>
              {modes.map((value) => {
                const { Icon, name, help, tone } = choices[value];
                const reason = privateOnly && value === "automatic"
                  ? automaticReason ?? "Paused for Google Workspace."
                  : blocked && value !== "never" ? blockedReason ?? "Grant account access first." : help;
                return (
                  <Menu.RadioItem key={value} value={value}
                    disabled={unavailable(value)} textValue={name}
                    className="flex cursor-pointer select-none items-start gap-2.5 rounded-lg px-3 py-2.5 outline-none data-[highlighted]:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring/60 data-[disabled]:cursor-not-allowed data-[disabled]:text-muted-foreground">
                    <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${unavailable(value) ? "text-muted-foreground" : tone}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{name}</span>
                      <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{reason}</span>
                    </span>
                    <Menu.ItemIndicator><Check aria-hidden className="mt-0.5 size-4 text-foreground" /></Menu.ItemIndicator>
                  </Menu.RadioItem>
                );
              })}
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {sensitive && (
        <Alert.Root open={confirming} onOpenChange={setConfirming}>
          <Alert.Portal>
            <Alert.Overlay className="fixed inset-0 z-[160] bg-black/40" />
            <Alert.Content
              onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}
              className="fixed left-1/2 top-1/2 z-[161] max-h-[90dvh] w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-background p-5 text-foreground shadow-lg">
              <Alert.Title className="flex items-center gap-2 text-base font-semibold">
                <CircleCheck aria-hidden className="size-5 shrink-0" /> Allow automatic use?
              </Alert.Title>
              <Alert.Description className="mt-2 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                This agent can run <strong className="font-medium text-foreground"><bdi>{label}</bdi></strong> without asking each time.
                It can send the inputs and receive the result.
              </Alert.Description>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <Alert.Cancel asChild><Button type="button" variant="ghost" size="sm" className="rounded-lg">Cancel</Button></Alert.Cancel>
                <Alert.Action asChild>
                  <Button type="button" size="sm" className="rounded-lg" disabled={busy || disabled || unavailable("automatic")}
                    onClick={() => onChange("automatic")}>Allow automatic</Button>
                </Alert.Action>
              </div>
            </Alert.Content>
          </Alert.Portal>
        </Alert.Root>
      )}
      <p id={id} className={blocked ? "col-span-2 text-xs text-muted-foreground" : "sr-only"}>
        {blocked ? blockedReason ?? "Grant account access to use this action." : active.help}
      </p>
    </div>
  );
}

export function ActionGroups({ item, tools, children }: {
  item: ToolCatalogItem;
  tools: Tool[];
  children: (tool: Tool) => ReactNode;
}) {
  if (item.connectionMode !== "oauth") return <div className="divide-y divide-border">{tools.map(children)}</div>;
  const reads = tools.filter((tool) => !isWriteAction(tool));
  const writes = tools.filter(isWriteAction);
  return (
    <div className="min-w-0">
      <ApprovalKey privateOnly={item.category === "google_workspace"} />
      {[{ label: "Read-only actions", actions: reads }, { label: "Write actions", actions: writes }].map(({ label, actions }) =>
        actions.length > 0 && (
          <section key={label} aria-label={label} className="mt-3">
            <h4 className="flex items-center gap-1.5 border-b border-border pb-2 text-xs font-medium text-muted-foreground">
              {label}<span className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums">{actions.length}</span>
            </h4>
            <div className="divide-y divide-border">{actions.map(children)}</div>
          </section>
        )
      )}
    </div>
  );
}

export function AgentAction({ item, tool, assignment, busy, disabled, onChange }: {
  item: ToolCatalogItem;
  tool: Tool;
  assignment?: { isEnabled?: boolean; approvalMode?: ApprovalMode | null };
  busy: boolean;
  disabled?: boolean;
  onChange: (mode: ApprovalMode) => void;
}) {
  const label = (tool.displayName || tool.name).replace(/^[^:]+:\s*/, "");
  const enabled = Boolean(assignment && assignment.isEnabled !== false);
  if (item.connectionMode !== "oauth") {
    return (
      <div className="flex items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-muted-foreground">{tool.description}</p>
        </div>
        <Switch aria-label={label} checked={enabled} disabled={disabled || busy}
          onCheckedChange={(checked) => onChange(checked ? "automatic" : "never")} />
      </div>
    );
  }
  const privateOnly = item.category === "google_workspace";
  const write = isWriteAction(tool);
  return (
    <ApprovalChoice
      label={label}
      description={tool.description}
      mode={effectiveActionMode(enabled, assignment?.approvalMode, write, privateOnly)}
      privateOnly={privateOnly}
      busy={busy}
      disabled={disabled}
      blocked={!canUseAction(item, tool)}
      blockedReason={awaitingVerification(item, tool) ? "Waiting for Google verification." : undefined}
      sensitive={write}
      onChange={onChange}
    />
  );
}
