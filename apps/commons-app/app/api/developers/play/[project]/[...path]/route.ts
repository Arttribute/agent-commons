import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { identityPlatformFetch } from "@/lib/identity-platform";
import { refuse, relay } from "@/lib/developer-api";

export const maxDuration = 300;

/**
 * The playground calls the same public API as everyone else, with a short-lived
 * project key. The key stays on this server and the browser never sees it.
 */
const gateway = () => (process.env.COMMONS_GATEWAY_URL ?? "https://api.agentcommons.io").replace(/\/$/, "");
const open = /^(chat|runtime|audio|realtime|storage|agents)(\/[A-Za-z0-9_.-]{1,128}){0,8}$/;
const LARGEST = 4_300_000;

const keys = new Map<string, { value: string; until: number }>();

async function keyFor(userId: string, projectId: string) {
  const name = `${userId}:${projectId}`;
  const held = keys.get(name);
  if (held && held.until > Date.now()) return { value: held.value };
  const response = await identityPlatformFetch(`/projects/${projectId}/playground-key`, { method: "POST" }).catch(() => null);
  if (!response) return { refused: refuse("Commons Identity is not answering. Try again in a moment.", 503) };
  if (!response.ok) return { refused: await relay(response) };
  const { data } = (await response.json()) as { data: { key: string; expiresAt: string } };
  if (keys.size > 2_000) keys.clear();
  // Renewed well before it runs out, so a long answer never loses its key.
  keys.set(name, { value: data.key, until: Date.parse(data.expiresAt) - 10 * 60_000 });
  return { value: data.key };
}

type Context = { params: Promise<{ project: string; path: string[] }> };

async function handle(request: NextRequest, { params }: Context) {
  const { project, path: parts } = await params;
  const path = parts.join("/");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(project) || !open.test(path) || parts.includes("..")) return refuse("Not found", 404);
  const userId = (await auth())?.user?.id;
  if (!userId) return refuse("Sign in again to continue.", 401);

  const { method } = request;
  const body = method === "GET" || method === "DELETE" ? undefined : await request.arrayBuffer();
  if (body && body.byteLength > LARGEST) return refuse("The playground takes up to 4 MB at a time. Use the API for larger files.", 413);

  for (let turn = 0; ; turn += 1) {
    const key = await keyFor(userId, project);
    if (key.refused) return key.refused;
    const headers = new Headers({ Authorization: `Bearer ${key.value}` });
    for (const name of ["content-type", "accept", "idempotency-key"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const response = await fetch(`${gateway()}/v1/${path}${request.nextUrl.search}`, {
      method, headers, body, cache: "no-store", signal: request.signal, redirect: "manual",
    }).catch(() => null);
    if (!response) return refuse(request.signal.aborted ? "Stopped" : "The API did not answer. Try again in a moment.", 502);
    // A key can be revoked while it is held here. Make a new one, once.
    if (response.status === 401 && turn === 0) {
      keys.delete(`${userId}:${project}`);
      await response.body?.cancel();
      continue;
    }
    const answer = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Accel-Buffering": "no",
    });
    for (const name of ["content-type", "content-disposition", "x-request-id", "retry-after"]) {
      const value = response.headers.get(name);
      if (value) answer.set(name, value);
    }
    return new NextResponse(response.status === 204 ? null : response.body, { status: response.status, headers: answer });
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
