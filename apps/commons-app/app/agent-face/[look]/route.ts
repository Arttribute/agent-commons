import { inkFor, readLook } from "@/lib/agent-look";

// Lightweight still for clients which use the avatar URL directly.
export async function GET(_request: Request, { params }: { params: Promise<{ look: string }> }) {
  const { look } = await params;
  const c = readLook("/agent-face/" + look);
  if (!c) return new Response(null, { status: 404 });
  const ink = inkFor(c.paper);
  const eyes = c.face === "square" ? 3 : 12;
  const glasses = c.glasses !== "none";
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <g stroke="${ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <rect x="7" y="22" width="106" height="84" rx="20" fill="${c.paper}"/>
    ${c.decoration === "halo" ? '<ellipse cx="60" cy="12" rx="26" ry="7" fill="none"/>' : ""}
    ${c.decoration === "horns" ? `<path d="M14 27L10 5L36 22M106 27L110 5L84 22" fill="${c.paper}"/>` : ""}
    ${[39,81].map((x) => `<rect x="${x-6}" y="45" width="12" height="21" rx="${eyes}" fill="${ink}"/>
    ${glasses ? `<rect x="${x-17}" y="38" width="34" height="34" rx="9" fill="${c.glasses === "shades" ? ink : "none"}"/>` : ""}`).join("")}
    ${glasses ? '<path d="M56 52h8"/>' : ""}
    <path d="M46 80 Q60 87 74 80 Q60 102 46 80" fill="${c.accent}"/>
    </g></svg>`, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=31536000, immutable" } });
}
