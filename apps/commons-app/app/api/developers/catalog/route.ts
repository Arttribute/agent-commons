import { NextResponse } from "next/server";
import { getCatalog } from "@/lib/catalog";

export async function GET() {
  const data = await getCatalog();
  return data
    ? NextResponse.json({ data }, { headers: { "Cache-Control": "private, max-age=300" } })
    : NextResponse.json({ error: "The model catalog is not available right now." }, { status: 503 });
}
