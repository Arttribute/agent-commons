import { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";
import { forProject, refuse } from "@/lib/developer-api";

const PERSON = /^[A-Za-z0-9_-]{1,64}$/;

/** Everyone in an app with their credits, or one person with their history. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const id = params.get("projectId"), person = params.get("person");
  const { access, refused } = await forProject(id, "usage.read");
  if (!access) return refused;
  if (person && !PERSON.test(person)) return refuse("Unknown person", 404);
  const query = new URLSearchParams();
  for (const name of ["search", "after"]) if (params.get(name)) query.set(name, params.get(name)!);
  return proxyBackend(`/v1/developer/apps/${id}/people${person ? `/${person}` : `?${query}`}`, { account: access.principalId });
}

/** Give someone credits, or take some back. */
export async function POST(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const id = params.get("projectId"), person = params.get("person") ?? "";
  const { access, refused } = await forProject(id, "limits.manage");
  if (!access) return refused;
  if (!PERSON.test(person)) return refuse("An ID takes 1 to 64 letters, digits, dashes or underscores");
  return proxyBackend(`/v1/developer/apps/${id}/people/${person}/credits`, {
    method: "POST",
    body: await request.json().catch(() => ({})),
    account: access.principalId,
  });
}
