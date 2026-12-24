import { NextRequest, NextResponse } from "next/server";
import { identityPlatformFetch } from "@/lib/identity-platform";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("projectId");
  const cursor = searchParams.get("cursor");
  if (!id || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) {
    return NextResponse.json({ error: "Choose a project" }, { status: 400 });
  }
  const response = await identityPlatformFetch(
    "/projects/" + id + "/export" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
  );
  return NextResponse.json(await response.json(), {
    status: response.status,
    headers: { "cache-control": "private, no-store" },
  });
}
