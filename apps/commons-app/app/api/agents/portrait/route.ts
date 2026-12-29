import { auth } from "@/auth";
import { backendAuthHeaders } from "@/lib/api-headers";

// Upload before the agent exists. The same image service used by profile
// photos also validates and flattens animated uploads to one PNG frame.
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Sign in to upload an image." }, { status: 401 });
  const base = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  if (!base) return Response.json({ error: "Uploads are unavailable." }, { status: 503 });
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024) {
    return Response.json({ error: "Choose an image under 2 MB." }, { status: 400 });
  }
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${base}/v1/files/profile-avatar`, {
    method: "POST", body, headers: await backendAuthHeaders({ session, preferUserToken: true }),
  });
  return Response.json(await res.json().catch(() => ({ error: "Upload failed." })), { status: res.status });
}
