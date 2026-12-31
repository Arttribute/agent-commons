import type { McpServerTemplate } from "./catalog";

export const providerProfiles = {
  linear: { name: "Linear", app: "mcp:linear", authorize: "https://mcp.linear.app/authorize", scope: "read" },
  granola: { name: "Granola", app: "meeting:granola", authorize: "https://mcp-auth.granola.ai/oauth2/authorize", scope: "mcp offline_access" },
  otter: { name: "Otter", app: "meeting:otter", authorize: "https://otter.ai/oauth2/authorize", scope: "conversations:read" },
  tldv: { name: "tl;dv", app: "meeting:tldv", authorize: "https://keycloak.tldv.io/realms/mcp.tldv.io/protocol/openid-connect/auth", scope: "mcp:tools" },
  fireflies: { name: "Fireflies", app: "meeting:fireflies", authorize: "https://api.fireflies.ai/authorize", scope: "profile" },
  higgsfield: { name: "Higgsfield", app: "media:higgsfield", authorize: "https://higgsfield.ai/_clerk/oauth/authorize", scope: "openid offline_access" },
} as const;
export type ProviderName = keyof typeof providerProfiles;

export function signInProvider(template: McpServerTemplate): ProviderName | undefined {
  if (template.connectionType === "higgsfield-api") return "higgsfield";
  if (template.credential === "linear" && template.url === "https://mcp.linear.app/mcp") return "linear";
  if (template.connectionType === "meeting-api" && template.meetingProvider !== "recall") return template.meetingProvider;
}

export function validHandoff(key: ProviderName, site: string, url: string) {
  try {
    const profile = providerProfiles[key];
    const target = new URL(url);
    const q = target.searchParams;
    const path = site + "/api/connections/" + key;
    return target.origin + target.pathname === profile.authorize && !target.username && !target.password && !target.hash &&
      [...q.keys()].every(k => q.getAll(k).length === 1) &&
      q.get("redirect_uri") === path + "/callback" && q.get("scope") === profile.scope &&
      q.get("response_type") === "code" && q.get("code_challenge_method") === "S256" &&
      /^[\w-]{43}$/.test(q.get("state") ?? "") && /^[\w-]{43}$/.test(q.get("code_challenge") ?? "") &&
      ((key === "otter" || key === "tldv") ? /^[\w.-]{6,155}$/.test(q.get("client_id") ?? "") : q.get("client_id") === path + "/client");
  } catch { return false; }
}
