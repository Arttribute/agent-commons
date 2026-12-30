import { NextResponse } from "next/server";
import { getCurrentCommonsUser } from "@/lib/current-user";
import { backendAuthHeaders } from "@/lib/api-headers";

async function socials(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const [agent, provider, action] = path;
  const { method } = request;
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(agent) ||
      (method === "GET" ? path.length !== 1 :
        !["x", "instagram"].includes(provider) ||
        (method === "POST" ? path.length !== 3 || action !== "connect" : path.length !== 2))) {
    return NextResponse.json({ error: "Unknown route" }, { status: 404 });
  }
  const origin = request.headers.get("origin");
  if (method !== "GET" && origin && new URL(request.url).origin !== origin) {
    return NextResponse.json({ error: "Use this app to manage accounts." }, { status: 403 });
  }
  const user = await getCurrentCommonsUser();
  if (!user?.userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const base = process.env.NEST_API_BASE_URL || process.env.NEXT_PUBLIC_NEST_API_BASE_URL ||
    process.env.AGENT_COMMONS_API_URL || process.env.NEXT_PUBLIC_AGENT_COMMONS_API_URL;
  try {
    const body = method === "PATCH" ? await request.json() : null;
    const response = await fetch(`${base?.replace(/\/$/, "")}/v1/socials/${path.join("/")}`, {
      method, redirect: "error", cache: "no-store",
      headers: { ...(await backendAuthHeaders()), "Content-Type": "application/json", "x-initiator": user.userId },
      body: body ? JSON.stringify({ approvalMode: body.approvalMode, labeled: body.labeled === true }) : undefined,
    });
    if (!response.ok) return NextResponse.json({ error: "Check the account and its public AI label." }, { status: response.status });
    return NextResponse.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Unable to update this social account." }, { status: 502 });
  }
}

export { socials as GET, socials as POST, socials as PATCH, socials as DELETE };
