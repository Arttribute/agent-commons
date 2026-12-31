import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { desktopRequestPolicy } from "@/lib/desktop-request-policy";
import { afterStoring, isSession, saveSession } from "@/lib/session-cookie";

/** Set after sending someone to sign in again, so it is tried once and never loops. */
const RETRIED = "agc-sign-in-again";

/**
 * The page or route behind the middleware reads the cookie the browser sent. If
 * the middleware has just renewed the session, that cookie is out of date and
 * the route would renew it a second time, so the new one is passed on.
 */
function passSession(request: Request, response: Response, changed: boolean) {
  const headers = saveSession(new Headers(response.headers), changed);
  const renewed = headers.getSetCookie().filter(isSession);
  if (renewed.length && headers.get("x-middleware-next") === "1") {
    const sent = new Headers(request.headers);
    sent.set("cookie", afterStoring(request.headers.get("cookie"), renewed));
    NextResponse.next({ request: { headers: sent } }).headers.forEach((value, name) => headers.set(name, value));
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Keep private application surfaces server-protected, and keep the marketing
 * landing page for signed-out visitors only. Deciding both at the edge means
 * authorization never depends on a client effect or localStorage value, and a
 * signed-in member never sees a flash of marketing before being routed home.
 */
async function cloudAuthMiddleware(request: NextRequest, event: NextFetchEvent) {
  let changed = true;
  const response = await auth((request) => {
    if (request.auth) changed = request.auth.changed !== false;
    const signedIn = Boolean(request.auth?.user?.id);
    const { pathname, search, origin } = request.nextUrl;

    // The sign-in can no longer be renewed. Commons Identity usually still knows
    // the person, so opening a page signs them in again without asking.
    if (
      signedIn && request.auth?.accessTokenError === "RefreshTokenRejected" &&
      request.headers.get("sec-fetch-dest") === "document" &&
      !pathname.startsWith("/api/") && !request.cookies.has(RETRIED) &&
      process.env.COMMONS_DESKTOP_SERVER !== "1"
    ) {
      const again = new URL("/api/auth/native/start", origin);
      again.searchParams.set("direct", "1");
      again.searchParams.set("callbackUrl", `${pathname}${search}`);
      const answer = NextResponse.redirect(again);
      answer.cookies.set(RETRIED, "1", { maxAge: 300, httpOnly: true, sameSite: "lax", path: "/" });
      return answer;
    }

    if (pathname === "/") {
      if (!signedIn) return NextResponse.next();
      return NextResponse.redirect(new URL("/new", origin));
    }

    if (signedIn) return NextResponse.next();

    // An expired session must never send a provider code or state through sign-in.
    if (pathname === "/api/meetings/recall" || /^\/api\/connections\/[^/]+\/callback\/?$/.test(pathname)) {
      return NextResponse.redirect(new URL("/studio/agents", origin), {
        status: 303, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
      });
    }
    const login = new URL("/login", origin);
    login.searchParams.set("callbackUrl", `${pathname}${search}`);
    return NextResponse.redirect(login);
  })(request, event as never);
  return response ? passSession(request, response, changed) : response;
}

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  const policy = desktopRequestPolicy({
    server: process.env.COMMONS_DESKTOP_SERVER === '1',
    local: request.cookies.get('commons-desktop-mode')?.value === 'private-local',
    path: request.nextUrl.pathname,
    mainToken: process.env.COMMONS_DESKTOP_MAIN_TOKEN,
    suppliedToken: request.headers.get('x-commons-desktop-main'),
  });
  if (policy === 'native' || policy === 'auth') return NextResponse.next();
  if (policy === 'local-session') return NextResponse.json(null);
  if (policy === 'block-cloud-api') return NextResponse.json({ error: 'Cloud APIs are unavailable in Local mode.' }, { status: 503 });
  if (policy === 'local-page') {
    if (request.nextUrl.pathname === '/') return NextResponse.redirect(new URL('/new', request.nextUrl.origin));
    return NextResponse.next();
  }
  if (request.method === "GET" && /^\/api\/connections\/(linear|higgsfield|granola|fireflies|tldv)\/client$/.test(request.nextUrl.pathname)) return NextResponse.next();
  if (request.nextUrl.pathname === "/api/desktop-search/search") return NextResponse.next();
  // Auth.js and the native sign-in handoff must remain reachable while signed
  // out. Guarding these routes redirects /login back to its own start route.
  if (request.nextUrl.pathname.startsWith("/api/auth/")) return NextResponse.next();
  // Only invitation routes support native user tokens. Their handlers verify
  // bearer credentials against identity; other APIs still require the cookie.
  if (["/api/referrals", "/api/referrals/email", "/api/referrals/qr"].includes(request.nextUrl.pathname)
    && request.headers.get('authorization')?.startsWith('Bearer ')) return NextResponse.next();
  // Prices are public, and the pricing page shows them to people who have not signed in.
  if (request.method === "GET" && request.nextUrl.pathname === "/api/billing/catalog") return NextResponse.next();
  if (request.method === 'GET' && /^\/api\/project-pages\/[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(request.nextUrl.pathname)) return NextResponse.next();
  return cloudAuthMiddleware(request, event);
}

export const config = {
  matcher: [
    "/",
    "/new",
    "/studio/:path*",
    "/sessions/:path*",
    "/settings/:path*",
    "/wallets/:path*",
    "/logs/:path*",
    "/usage/:path*",
    "/developers/:path*",
    "/library/:path*",
    "/brains/:path*",
    "/knowledge/:path*",
    "/projects/:path*",
    "/api/:path*",
  ],
};
