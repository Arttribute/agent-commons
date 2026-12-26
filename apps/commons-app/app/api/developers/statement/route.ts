import { NextRequest, NextResponse } from "next/server";
import { backendAuthHeaders } from "@/lib/api-headers";
import { requireCurrentCommonsUser } from "@/lib/current-user";

const baseUrl = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;

/** A month of spending as a spreadsheet. */
export async function GET(request: NextRequest) {
  if (!baseUrl) return NextResponse.json({ error: "Server base URL not configured" }, { status: 500 });
  const { user, response } = await requireCurrentCommonsUser();
  if (!user) return response;
  const month = request.nextUrl.searchParams.get("month") ?? "";
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
    return NextResponse.json({ error: "Choose a month" }, { status: 400 });
  const upstream = await fetch(`${baseUrl}/v1/developer/statement?month=${month}&format=csv`, {
    cache: "no-store",
    headers: await backendAuthHeaders(),
  }).catch(() => null);
  if (!upstream?.ok)
    return NextResponse.json({ error: "The statement is not available right now" }, { status: upstream?.status ?? 503 });
  return new NextResponse(upstream.body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="agent-commons-${month}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
