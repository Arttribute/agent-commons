import { handlers } from "@/auth";
import { saveSession } from "@/lib/session-cookie";
import type { NextRequest } from "next/server";

async function authResponse(
  request: NextRequest,
  handler: (request: NextRequest) => Promise<Response>,
) {
  const response = await handler(request);
  if (request.nextUrl.pathname !== "/api/auth/session" || !response.ok) {
    return response;
  }

  // auth() uses Auth.js's internal session action, which needs the token for
  // server-to-server calls. The browser session endpoint must only return the
  // identity fields that the UI actually uses. A renewed session is saved with
  // Auth.js's Set-Cookie headers.
  const session = await response.clone().json().catch(() => undefined);
  // Auth.js returns JSON null for visitors without a session. Preserve that
  // response (and its CSRF cookies) for SessionProvider's signed-out state.
  if (session === null) return response;
  if (!session || typeof session !== "object" || Array.isArray(session)) {
    return Response.json({ error: "Invalid session response" }, { status: 502 });
  }
  const { user, expires, authSessionVersion, changed } = session as Record<string, unknown>;
  const headers = saveSession(new Headers(response.headers), changed !== false);
  headers.delete("content-length");
  headers.set("Cache-Control", "private, no-store");
  return Response.json({ user, expires, authSessionVersion }, {
    status: response.status,
    headers,
  });
}

export function GET(request: NextRequest) {
  return authResponse(request, handlers.GET);
}

export function POST(request: NextRequest) {
  return authResponse(request, handlers.POST);
}
