import "server-only";
import { auth } from "@/auth";
import { signedOut } from "@/lib/token-refresh";

function identityOrigin() {
  const issuer = process.env.COMMONS_IDENTITY_ISSUER?.trim();
  if (!issuer) return null;
  return issuer.replace(/\/api\/auth\/?$/, "").replace(/\/$/, "");
}

const unreachable = () =>
  Response.json(
    { error: "We could not reach Commons Identity. You are still signed in. Try again in a moment." },
    { status: 503 },
  );

export async function identityPlatformFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const origin = identityOrigin();
  if (!origin) {
    return Response.json(
      { error: "Commons Identity is not configured" },
      { status: 500 },
    );
  }

  const session = await auth();
  if (!session?.user?.id || signedOut(session)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.accessTokenError) return unreachable();

  return fetch(`${origin}/api/platform${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
      Authorization: `Bearer ${session.accessToken}`,
    },
  }).catch(unreachable);
}
