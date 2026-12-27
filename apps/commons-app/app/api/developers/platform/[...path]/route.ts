import { NextRequest } from "next/server";
import { identityPlatformFetch } from "@/lib/identity-platform";
import { refuse, relay } from "@/lib/developer-api";

/**
 * Teams, projects, keys and request logs live in Commons Identity, which checks
 * the person's role on every call. This list is closed on purpose: routes that
 * hand out secrets for the server, such as playground keys, stay out of it.
 */
const id = "[A-Za-z0-9_-]{1,128}";
const routes: [method: string, path: RegExp][] = [
  ["GET", /^roles$/],
  ["GET", /^scopes$/],
  ["GET|POST", /^workspaces$/],
  ["GET|PATCH|DELETE", new RegExp(`^workspaces/${id}$`)],
  ["GET", new RegExp(`^workspaces/${id}/(traffic|activity|members)$`)],
  ["PATCH|DELETE", new RegExp(`^workspaces/${id}/members/${id}$`)],
  ["POST", new RegExp(`^workspaces/${id}/invites$`)],
  ["POST", new RegExp(`^workspaces/${id}/invites/${id}/resend$`)],
  ["DELETE", new RegExp(`^workspaces/${id}/invites/${id}$`)],
  ["POST", new RegExp(`^workspaces/${id}/handover$`)],
  ["GET", /^invites$/],
  ["POST", /^invites\/accept$/],
  ["GET|POST", /^projects$/],
  ["PATCH", new RegExp(`^projects/${id}$`)],
  ["GET", new RegExp(`^projects/${id}/(access|stats|logs)$`)],
  ["GET", new RegExp(`^projects/${id}/logs/${id}$`)],
  ["GET|POST", new RegExp(`^projects/${id}/(api-keys|move)$`)],
  ["PATCH|DELETE", new RegExp(`^api-keys/${id}$`)],
  ["POST", new RegExp(`^api-keys/${id}/rotate$`)],
];

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: NextRequest, { params }: Context) {
  const path = (await params).path.join("/");
  const { method } = request;
  if (!routes.some(([methods, pattern]) => methods.split("|").includes(method) && pattern.test(path)))
    return refuse("Not found", 404);
  const body = method === "POST" || method === "PATCH" ? await request.text() : undefined;
  if (body && body.length > 20_000) return refuse("That is too long.", 413);
  const response = await identityPlatformFetch(`/${path}${request.nextUrl.search}`, {
    method,
    body: method === "POST" || method === "PATCH" ? body || "{}" : undefined,
  }).catch(() => null);
  return response ? relay(response) : refuse("Commons Identity is not answering. Try again in a moment.", 503);
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
