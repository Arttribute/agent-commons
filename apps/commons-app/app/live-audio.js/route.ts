import { liveAudioWorklet } from "@agent-commons/sdk/realtime";

export const dynamic = "force-static";
export const GET = () => new Response(liveAudioWorklet(), {
  headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600" },
});
