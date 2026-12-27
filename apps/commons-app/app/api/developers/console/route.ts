import { identityPlatformFetch } from "@/lib/identity-platform";
import { relay } from "@/lib/developer-api";
import { NextResponse } from "next/server";

/** What the console needs before it can draw anything, in one request. */
export async function GET() {
  const [workspaces, projects, invites] = await Promise.all(
    ["/workspaces", "/projects", "/invites"].map((path) => identityPlatformFetch(path)),
  );
  if (!workspaces.ok) return relay(workspaces);
  if (!projects.ok) return relay(projects);
  const read = async (response: Response) => (await response.json()).data;
  return NextResponse.json(
    {
      data: {
        workspaces: await read(workspaces),
        projects: await read(projects),
        invites: invites.ok ? await read(invites) : [],
      },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
