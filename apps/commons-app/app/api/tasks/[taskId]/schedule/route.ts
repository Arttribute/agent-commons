import { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await params;
  const body = await req.json().catch(() => ({}));
  return proxyBackend(`/v1/tasks/${encodeURIComponent(taskId)}/schedule`, { method: "PATCH", body });
}
