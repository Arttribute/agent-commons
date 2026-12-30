"use client";

import { useId } from "react";
import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { canUseAction } from "@/lib/agent-setup";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import type { Tool } from "@/types/tool";

const choices = [
  ["never", "Never", "The agent can’t use this action."],
  ["request", "Request", "Review the details in chat before each use."],
  ["automatic", "Automatic", "The agent can run this action without asking."],
] as const;

export type ApprovalMode = (typeof choices)[number][0];

export function ApprovalChoice({ label, description, mode, busy, disabled, blocked, sensitive, onChange }: {
  label: string;
  description?: string | null;
  mode: ApprovalMode;
  busy: boolean;
  disabled?: boolean;
  blocked?: boolean;
  sensitive?: boolean;
  onChange: (next: ApprovalMode) => void;
}) {
  const group = useId();
  const hint = choices.find(([value]) => value === mode)?.[2];
  return (
    <fieldset className="min-w-0 py-3" disabled={busy || disabled} aria-describedby={group + "-hint"}>
      <legend className="float-left mb-1 flex w-full items-center gap-2 text-sm font-medium">
        <span className="min-w-0 break-words first-letter:uppercase">{label}</span>
        {busy && <Loader2 aria-label="Saving" className="size-3.5 animate-spin" />}
      </legend>
      {description && <p className="clear-both break-words text-xs text-muted-foreground">{description}</p>}
      <div className="clear-both flex pt-2">
        <div className="grid w-full max-w-sm grid-cols-[1fr_1fr_1.12fr] gap-0.5 rounded-lg bg-muted p-1">
          {choices.map(([value, name, help]) => (
            <label key={value} className="min-w-0" title={help}>
              <input
                type="radio"
                name={group}
                className="peer sr-only"
                checked={mode === value}
                value={value}
                disabled={blocked && value !== "never"}
                onChange={() => {
                  if (value === "automatic" && sensitive && !window.confirm(
                    `Allow “${label}” to run automatically? This agent will be able to use the action and send its inputs without asking again.`
                  )) return;
                  onChange(value);
                }}
              />
              <span className="block cursor-pointer rounded-md px-0.5 py-2 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground peer-checked:bg-background peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                {name}
              </span>
            </label>
          ))}
        </div>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground" id={group + "-hint"}>
        {blocked ? "Grant account access above to use this action." : hint}
      </p>
    </fieldset>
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
  const spec = tool.apiSpec;
  const write = spec?.requiresConfirmation ||
    (!["GET", "HEAD"].includes(spec?.method?.toUpperCase() ?? "") && tool.name !== "hubspot_search_contacts");
  return (
    <ApprovalChoice
      label={label}
      description={tool.description}
      mode={enabled ? assignment?.approvalMode ?? (write ? "request" : "automatic") : "never"}
      busy={busy}
      disabled={disabled}
      blocked={!canUseAction(item, tool)}
      sensitive={write}
      onChange={onChange}
    />
  );
}
