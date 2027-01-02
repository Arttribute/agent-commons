import type { ToolCatalogItem } from "./catalog";

// A linked Google identity alone doesn't grant Gmail access. Owners can
// still configure the agent's choices while Google reviews an action.
export function chatAccessTab(item: ToolCatalogItem, agentId?: string) {
  if (!agentId || item.connectionMode !== "oauth" ||
      (!item.tools?.length && item.authProviderKey !== "hubspot_mcp")) return "account";
  const pending = item.category === "google_workspace" && item.oauthConnectionId &&
    item.pendingScopes?.length && item.status === "available";
  return item.status === "connected" || pending ? "agent" : "account";
}

// Copilot may select a built-in setup form. It cannot supply a URL, scopes,
// credentials or an approval choice. All options come from the signed-in UI.
export const setupNames = {
  "google:gmail": "Gmail", "google:calendar": "Google Calendar", "google:meet": "Google Meet",
  "google:drive": "Google Drive", "google:sheets": "Google Sheets",
  "oauth:zoom": "Zoom", "oauth:teams": "Microsoft Teams",
  "oauth:github": "GitHub", "oauth:slack": "Slack",
  "oauth:hubspot-mcp": "HubSpot MCP", "oauth:hubspot": "HubSpot",
  "oauth:canva": "Canva", "oauth:x": "X", "oauth:instagram": "Instagram",
  "channel:discord": "Discord", "channel:slack": "Slack channel",
  "media:higgsfield": "Higgsfield",
  "meeting:otter": "Otter", "meeting:tldv": "tl;dv", "meeting:granola": "Granola",
  "meeting:fireflies": "Fireflies", "meeting:recall": "Recall.ai",
  "mcp:linear": "Linear", "mcp:deepwiki": "DeepWiki",
  "mcp:cloudflare-docs": "Cloudflare Docs", "mcp:aws-knowledge": "AWS Knowledge",
  "mcp:microsoft-learn": "Microsoft Learn",
} as const;

// Keep only an unambiguous built-in form when a Studio link or OAuth
// return goes through the legacy /studio/tools route.
export function customizeToolsUrl(search: string): string {
  const ids = new URLSearchParams(search).getAll("app");
  const path = "/studio/customize/tools";
  return ids.length === 1 && Object.hasOwn(setupNames, ids[0])
    ? `${path}?app=${encodeURIComponent(ids[0])}`
    : path;
}

export type Setup = { catalogId: keyof typeof setupNames; agentId?: string; inboxReadPending?: boolean };

export function connectorSetups(results: unknown[]): Setup[] {
  const forms = new Map<string, Setup>();
  for (let value of results) {
    try {
      for (let depth = 0; depth < 5; depth++) {
        if (typeof value === "string" && value.length < 32000) value = JSON.parse(value);
        if (!value || typeof value !== "object") break;
        const row = value as Record<string, unknown>;
        if (row.connectorSetup && typeof row.connectorSetup === "object") {
          const { catalogId, agentId } = row.connectorSetup as Setup;
          if (typeof catalogId !== "string" || !Object.hasOwn(setupNames, catalogId)) break;
          if (agentId !== undefined && (typeof agentId !== "string" || !/^[a-f0-9-]{36}$/i.test(agentId))) break;
          const inboxReadPending = catalogId === "google:gmail" && Array.isArray(row.pendingPermissions)
            && row.pendingPermissions.includes("https://www.googleapis.com/auth/gmail.readonly");
          forms.set(catalogId + agentId, { catalogId, agentId, ...(inboxReadPending && { inboxReadPending: true }) });
          break;
        }
        value = row.toolData ?? row.output ?? row.data;
      }
    } catch { /* Ignore unrelated tool output. */ }
  }
  return [...forms.values()].slice(0, 6);
}
