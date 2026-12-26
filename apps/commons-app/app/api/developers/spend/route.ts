import { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";

/** Spending across every app the signed-in person pays for. */
export async function GET(request: NextRequest) {
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  return proxyBackend(`/v1/developer/usage?${query}`);
}
