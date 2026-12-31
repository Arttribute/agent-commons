import { NextRequest, NextResponse } from "next/server";
import { backendAuthHeaders } from "@/lib/api-headers";
import { getCurrentCommonsUser } from "@/lib/current-user";
import { providerProfiles, validHandoff, type ProviderName } from "@/lib/tools/provider-sign-in";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Context = { params: Promise<{ provider: string; operation: string }> };
const sites = ["https://www.agentcommons.io", "https://staging.agentcommons.io"];
const known = (key: string): key is ProviderName => Object.hasOwn(providerProfiles, key);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const options = { httpOnly: true, sameSite: "lax", secure: true, path: "/" } as const;
const failed = () => NextResponse.json({ error: "Open this connection in Studio and try again." }, { status: 400, headers });

async function setup(agentId: string, body: object) {
  const base = process.env.NEST_API_BASE_URL || process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  if (!base || !uuid.test(agentId) || !await getCurrentCommonsUser()) throw Error();
  const result = await fetch(base.replace(/\/$/, "") + "/v1/mcp/servers/provider-sign-in?ownerType=agent&ownerId=" + agentId, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(50_000),
    headers: { ...await backendAuthHeaders(), "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!result.ok) throw Error();
  return result.json();
}

export async function POST(request: NextRequest, ctx: Context) {
  const site = request.nextUrl.origin;
  const { provider, operation } = await ctx.params;
  if (!sites.includes(site) || !known(provider) || operation !== "start" || request.headers.get("origin") !== site ||
      !request.headers.get("content-type")?.startsWith("application/json")) return failed();
  try {
    const { agentId } = await request.json();
    if (typeof agentId !== "string" || !uuid.test(agentId)) return failed();
    const { ticket, authorizationUrl } = await setup(agentId, { action: "start", provider });
    if (typeof ticket !== "string" || !/^[\w-]{50,3500}$/.test(ticket) || !validHandoff(provider, site, authorizationUrl)) return failed();
    const response = NextResponse.json({ authorizationUrl }, { headers });
    response.cookies.set("__Host-connect-" + provider, agentId + "." + ticket, { ...options, maxAge: 600 });
    return response;
  } catch { return failed(); }
}

export async function GET(request: NextRequest, ctx: Context) {
  const { origin, searchParams } = request.nextUrl;
  const { provider, operation } = await ctx.params;
  if (!sites.includes(origin) || !known(provider)) return failed();
  const profile = providerProfiles[provider];
  const path = origin + "/api/connections/" + provider;
  if (operation === "client" && provider !== "otter" && provider !== "tldv") {
    return NextResponse.json({
      client_id: path + "/client", client_name: origin === sites[0] ? "Agent Commons" : "Agent Commons Staging",
      client_uri: origin, policy_uri: "https://www.agentcommons.io/privacy",
      redirect_uris: [path + "/callback"], token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: profile.scope,
    }, { headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
  }
  if (operation !== "callback") return failed();
  const cookie = "__Host-connect-" + provider;
  const [agentId, ticket] = (request.cookies.get(cookie)?.value ?? "").split(".");
  let status = "cancelled";
  if (uuid.test(agentId) && ticket && !searchParams.has("error") &&
      searchParams.getAll("code").length === 1 && searchParams.getAll("state").length === 1) {
    status = "check";
    try {
      const result = await setup(agentId, { action: "finish", provider, ticket,
        state: searchParams.get("state"), code: searchParams.get("code") });
      if (result?.connected && result.actions > 0) status = "connected";
    } catch { /* Never return authorization codes or provider error bodies. */ }
  }
  const destination = uuid.test(agentId)
    ? "/studio/agents/" + agentId + "?section=tools&app=" + encodeURIComponent(profile.app) + "&connection=" + status
    : "/studio/agents";
  const response = NextResponse.redirect(new URL(destination, origin), { status: 303, headers });
  response.cookies.set(cookie, "", { ...options, maxAge: 0 });
  return response;
}
