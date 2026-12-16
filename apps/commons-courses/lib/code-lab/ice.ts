export async function iceServers() {
  const key = process.env.COMMONLAB_TURN_KEY_ID,
    token = process.env.COMMONLAB_TURN_API_TOKEN;
  if (key && token) {
    try {
      const response = await fetch(
        "https://rtc.live.cloudflare.com/v1/turn/keys/" +
          encodeURIComponent(key) +
          "/credentials/generate-ice-servers",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 3600 }),
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        },
      );
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data.iceServers) && data.iceServers.length)
          return data.iceServers;
      }
    } catch {
      /* Direct ICE can still connect without a relay. */
    }
  }
  return [{ urls: "stun:stun.cloudflare.com:3478" }];
}
