import "server-only";
import { NextResponse } from "next/server";
import { identityPlatformFetch } from "@/lib/identity-platform";

/**
 * The console works on behalf of a workspace. Identity decides who may do what,
 * and names the account the API should use. Nothing here trusts the browser.
 */
export type ProjectAccess = {
  project: { id: string; name: string; environment: string; status: string; workspaceId: string };
  workspace: { id: string; name: string; kind: string };
  role: string;
  permissions: string[];
  principalId: string;
  userId: string;
};

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const none = { "Cache-Control": "private, no-store" };

export const refuse = (error: string, status = 400) =>
  NextResponse.json({ error }, { status, headers: none });

/** Sends an identity answer to the browser without caching it. */
export async function relay(response: Response) {
  if (response.status === 204) return new NextResponse(null, { status: 204, headers: none });
  const body = await response.json().catch(() => ({ error: "Commons Identity sent an answer we could not read." }));
  return NextResponse.json(body, { status: response.status, headers: none });
}

type Allowed<T> = { access: T; refused?: undefined } | { access?: undefined; refused: NextResponse };

export async function forProject(projectId: string | null, permission: string): Promise<Allowed<ProjectAccess>> {
  if (!projectId || !ID.test(projectId)) return { refused: refuse("Choose a project") };
  const response = await identityPlatformFetch(`/projects/${projectId}/access`).catch(() => null);
  if (!response) return { refused: refuse("Commons Identity is not answering. Try again in a moment.", 503) };
  if (!response.ok) return { refused: await relay(response) };
  const access = (await response.json()).data as ProjectAccess;
  return access.permissions.includes(permission)
    ? { access }
    : { refused: refuse("Your role does not allow this. Ask an owner or admin of the workspace.", 403) };
}

/** Without a workspace, the person's own account answers, as it always has. */
export async function forWorkspace(
  workspaceId: string | null,
  permission: string,
): Promise<Allowed<{ principalId?: string }>> {
  if (!workspaceId) return { access: {} };
  if (!ID.test(workspaceId)) return { refused: refuse("Choose a workspace") };
  const response = await identityPlatformFetch(`/workspaces/${workspaceId}`).catch(() => null);
  if (!response) return { refused: refuse("Commons Identity is not answering. Try again in a moment.", 503) };
  if (!response.ok) return { refused: await relay(response) };
  const { data } = (await response.json()) as { data: { id: string; kind: string; permissions: string[] } };
  if (data.id !== workspaceId) return { refused: refuse("Workspace does not match the request.", 403) };
  if (!data.permissions.includes(permission))
    return { refused: refuse("Your role does not allow this. Ask an owner or admin of the workspace.", 403) };
  return { access: data.kind === "personal" ? {} : { principalId: data.id } };
}
