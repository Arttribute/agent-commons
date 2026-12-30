import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { canUseAction } from "@/lib/agent-setup";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import type { Tool } from "@/types/tool";

export function AgentAction({
  item, tool, enabled, busy, disabled, onChange,
}: {
  item: ToolCatalogItem;
  tool: Tool;
  enabled: boolean;
  busy: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const label = (tool.displayName || tool.name).replace(/^[^:]+:\s*/, "");
  const allowed = canUseAction(item, tool);
  const spec = tool.apiSpec;
  const review = item.connectionMode === "oauth" && (spec?.requiresConfirmation ||
    (!["GET", "HEAD"].includes(spec?.method?.toUpperCase() ?? "") && tool.name !== "hubspot_search_contacts"));
  const policy = !allowed ? "Account permission required" : review ? "Ask every time" : "Allow";
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium first-letter:uppercase">{label}</p>
        <p className="text-xs text-muted-foreground">{tool.description}</p>
        <p className="mt-1 text-xs">{enabled || !allowed ? policy : review ? "Off · Will ask every time" : "Off"}</p>
      </div>
      {busy ? <Loader2 aria-label="Saving" className="size-4 animate-spin" /> : (
        <Switch
          aria-label={label}
          checked={enabled}
          disabled={disabled || (!allowed && !enabled)}
          onCheckedChange={onChange}
        />
      )}
    </div>
  );
}
