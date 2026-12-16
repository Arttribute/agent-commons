import { z } from "zod";

export function videoSource(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
    const segments = url.pathname.split("/").filter(Boolean);
    if (["youtu.be", "youtube.com", "youtube-nocookie.com"].includes(host)) {
      const id =
        host === "youtu.be"
          ? segments[0]
          : url.searchParams.get("v") || segments[1];
      if (!id || !/^[-\w]{11}$/.test(id)) return null;
      return {
        type: "embed",
        url: "https://www.youtube-nocookie.com/embed/" + id,
        host: "YouTube",
      };
    }
    if (host === "vimeo.com" || host === "player.vimeo.com") {
      const id = segments.at(-1);
      if (!id || !/^\d+$/.test(id)) return null;
      return {
        type: "embed",
        url: "https://player.vimeo.com/video/" + id + "?dnt=1",
        host: "Vimeo",
      };
    }
    return /\.(mp4|webm|m4v|ogv)$/i.test(url.pathname)
      ? { type: "file", url: url.href, host }
      : null;
  } catch {
    return null;
  }
}
export type Feed = {
  mode: "off" | "recording" | "live" | "tutor";
  url?: string;
  placement?: "floating" | "guide";
};
const placement = z.enum(["floating", "guide"]).optional();
const sourceUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((s) => !!videoSource(s));
export const feedSchema: z.ZodType<Feed> = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("off") }).strict(),
  z.object({ placement, mode: z.literal("tutor") }).strict(),
  z
    .object({ placement, mode: z.literal("recording"), url: sourceUrl })
    .strict(),
  z
    .object({ placement, mode: z.literal("live"), url: sourceUrl.optional() })
    .strict(),
]);
export const guidanceFields = { feed: feedSchema.optional() };
export const isCall = (feed?: Feed) => feed?.mode === "live" && !feed.url;
export function courseFeed(raw: unknown): Feed | undefined {
  const result = feedSchema.safeParse(raw);
  return result.success && !isCall(result.data) ? result.data : undefined;
}
export const feedLabels = {
  off: "No feed",
  recording: "Recorded lesson",
  live: "Live educator",
  tutor: "AI tutor",
};
export const callAction = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("request"),
      offer: z.string().min(10).max(45000),
    })
    .strict(),
  z.object({ type: z.literal("read"), key: z.string().uuid() }).strict(),
  z
    .object({
      type: z.literal("answer"),
      key: z.string().uuid(),
      answer: z.string().min(10).max(45000),
    })
    .strict(),
  z.object({ type: z.literal("end"), key: z.string().uuid() }).strict(),
  z.object({ type: z.literal("ice") }).strict(),
]);
export type CallAction = z.infer<typeof callAction>;
export const callExpiry = 120000;
export const tutorInterval = 20000;
