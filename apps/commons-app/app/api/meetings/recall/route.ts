import { NextRequest, NextResponse } from "next/server";
import { backendAuthHeaders } from "@/lib/api-headers";
import { getCurrentCommonsUser } from "@/lib/current-user";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const cookie = "__Host-meeting-setup";
const options = { httpOnly: true, sameSite: "lax", secure: true, path: "/" } as const;
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const sites = ["https://www.agentcommons.io", "https://staging.agentcommons.io"];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const regions = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const failed = () => NextResponse.json({ error: "Open Meetings on the Agent Commons website and try again." }, { status: 400, headers });

async function setup(agentId: string, body: object) {
  const base = process.env.NEST_API_BASE_URL || process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  if (!base || !uuid.test(agentId) || !await getCurrentCommonsUser()) throw Error();
  const result = await fetch(`${base.replace(/\/$/, "")}/v1/mcp/servers/recall-setup?ownerType=agent&ownerId=${agentId}`, {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { ...await backendAuthHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(52_000),
  });
  if (!result.ok) throw Error();
  return result.json();
}

export async function POST(request: NextRequest) {
  const site = request.nextUrl.origin;
  if (!sites.includes(site) || request.headers.get("origin") !== site ||
      !request.headers.get("content-type")?.startsWith("application/json")) return failed();
  try {
    const { agentId, region, createKey } = await request.json();
    if (typeof agentId !== "string" || !regions.includes(region) || createKey !== true) return failed();
    const { ticket, authorizationUrl } = await setup(agentId, { action: "start", region, createKey });
    const uri = new URL(authorizationUrl);
    if (uri.origin !== `https://${region}.recall.ai` || uri.pathname !== "/oauth/authorize" ||
        uri.searchParams.get("redirect_uri") !== site + "/api/meetings/recall" ||
        typeof ticket !== "string" || !/^[\w-]{50,3500}$/.test(ticket)) return failed();
    const response = NextResponse.json({ authorizationUrl }, { headers });
    response.cookies.set(cookie, agentId + "." + ticket, { ...options, maxAge: 600 });
    return response;
  } catch { return failed(); }
}

export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  if (!sites.includes(origin)) return failed();
  const [agentId, ticket] = (request.cookies.get(cookie)?.value ?? "").split(".");
  let status = "cancelled";
  if (uuid.test(agentId) && ticket && !searchParams.has("error") && searchParams.has("code")) {
    status = "check";
    try {
      const result = await setup(agentId, {
        action: "finish", code: searchParams.get("code"), state: searchParams.get("state"), ticket,
      });
      if (result?.connected) status = "connected";
    } catch { /* Keep signed URLs, provider errors and codes out of logs and redirects. */ }
  }
  const path = uuid.test(agentId) ? "/studio/agents/" + agentId + "?section=meetings&recall=" + status : "/studio/agents";
  const response = NextResponse.redirect(new URL(path, origin), { status: 303, headers });
  response.cookies.set(cookie, "", { ...options, maxAge: 0 });
  return response;
}
