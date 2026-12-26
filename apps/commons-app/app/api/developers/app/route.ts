import { NextRequest, NextResponse } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";

function projectOf(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("projectId") ?? "";
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}
const missing = () => NextResponse.json({ error: "Choose a project" }, { status: 400 });

/** One app's usage, limits and what it is doing now. */
export async function GET(request: NextRequest) {
  const id = projectOf(request);
  if (!id) return missing();
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  return proxyBackend(`/v1/developer/apps/${id}?${query}`);
}

/** The owner's own lower limits and monthly budget. */
export async function PUT(request: NextRequest) {
  const id = projectOf(request);
  if (!id) return missing();
  return proxyBackend(`/v1/developer/apps/${id}/controls`, {
    method: "PUT",
    body: await request.json().catch(() => ({})),
  });
}
