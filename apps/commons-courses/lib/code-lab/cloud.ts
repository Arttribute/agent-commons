import { z } from "zod";
import { toolEnabled, type Settings } from "./project.ts";
export function cloudEnabled(settings: Settings) {
  return (
    !settings.paused &&
    (["creative", "files", "cloud"] as const).every((t) =>
      toolEnabled(settings.tools, t),
    )
  );
}
const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[\w-]+$/);
const mime = {
  png: "image/png",
  html: "text/html",
  webm: "video/webm",
  mp4: "video/mp4",
};
const value = z.union([z.string().max(1200), z.number().finite(), z.boolean()]);
const media = z.object({
  settings: z
    .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,60}$/), value)
    .refine((s) => Object.keys(s).length <= 25)
    .optional(),
  operation: z.enum(["generate", "transform"]).optional(),
  prompt: z.string().trim().min(1).max(12000),
  modelKey: z.string().min(1).max(150),
  inputItemIds: z.array(id).max(24),
});
export const requestSchema = z.object({
  id: z
    .string()
    .regex(/^[a-f0-9]{24}$/i)
    .optional(),
  action: z.discriminatedUnion("op", [
    z.object({
      op: z.literal("save"),
      format: z.enum(["png", "html", "webm", "mp4"]),
      name: z.string().max(80),
      base64: z
        .string()
        .min(8)
        .max(3800000)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    }),
    z.object({
      op: z.literal("arcade"),
      source: z.string().min(1).max(120000),
      title: z.string().trim().min(1).max(80),
    }),
    z.object({ op: z.literal("library") }),
    z.object({ op: z.literal("download"), itemId: id }),
    z.object({
      op: z.literal("models"),
      kind: z.enum(["image", "video", "audio", "music"]),
    }),
    media.extend({ op: z.literal("quote") }),
    media.extend({
      op: z.literal("generate"),
      approvedCredits: z.number().nonnegative(),
      requestId: z.string().uuid(),
    }),
    z.object({ op: z.literal("status"), jobId: id }),
  ]),
});
export type CloudAction = z.infer<typeof requestSchema>["action"];
const field = z.object({
  key: z.string(),
  label: z.string(),
  type: z.string(),
  default: value.optional(),
  options: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  help: z.string().optional(),
});
const model = z.object({
  provider: z.string().optional(),
  description: z.string().optional(),
  settings: z.array(field).default([]),
  modelKey: z.string(),
  displayName: z.string(),
  kind: z.string(),
  operations: z.array(z.string()),
  inputKinds: z.array(z.string()),
  maxInputs: z.number(),
  available: z.boolean(),
});
export type MediaModel = z.infer<typeof model>;
const job = z.object({
  jobId: id,
  status: z.string(),
  outputItemId: id.nullish(),
});
export type Job = z.infer<typeof job>;
const item = z.object({ itemId: id, name: z.string(), kind: z.string() });
export type MediaFile = z.infer<typeof item>;
export class StudioError extends Error {}
export async function cloudAction(
  action: CloudAction,
  request: (path: string, body?: unknown, method?: string) => Promise<unknown>,
  agent: () => Promise<string>,
) {
  switch (action.op) {
    case "library": {
      const entries = z.array(item).parse(await request("/library?limit=60"));
      return {
        items: entries.filter((e) =>
          ["image", "video", "audio", "music"].includes(e.kind),
        ),
      };
    }
    case "download": {
      return z
        .object({ url: z.string().url().startsWith("https://") })
        .parse(await request("/library/" + action.itemId + "/download"));
    }
    case "models": {
      const { models } = z
        .object({ models: z.array(model) })
        .parse(await request("/canvas/models"));
      return {
        models: models.filter((m) => m.available && m.kind === action.kind),
      };
    }
    case "status":
      return job.parse(await request("/canvas/generations/" + action.jobId));
    case "save": {
      const { format, base64 } = action;
      const bytes = Buffer.from(base64, "base64");
      const valid =
        format === "png"
          ? bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
          : format === "html"
            ? bytes.toString("utf8", 0, 15).toLowerCase() === "<!doctype html>"
            : format === "webm"
              ? bytes.subarray(0, 4).toString("hex") === "1a45dfa3"
              : bytes.toString("ascii", 4, 8) === "ftyp";
      if (!valid) throw new StudioError("The exported file is incomplete.");
      const form = new FormData();
      form.append(
        "files",
        new Blob([bytes], { type: mime[format] }),
        (action.name.replace(/[^\p{L}\p{N}_ -]/gu, "").trim() || "Project") +
          "." +
          format,
      );
      const [file] = z
        .array(z.object({ fileId: id }))
        .min(1)
        .parse(await request("/files/upload", form));
      return { itemId: file.fileId };
    }
    case "arcade": {
      const files = [{ path: "index.html", content: action.source }];
      if (Buffer.byteLength(JSON.stringify(files)) > 116000)
        throw new StudioError(
          "This game exceeds Arcade’s 120 KB limit. Simplify your artwork or download the HTML.",
        );
      const prefix = "/agents/" + id.parse(await agent()) + "/arcade";
      const status = z
        .object({ connected: z.boolean() })
        .parse(await request(prefix + "/status"));
      if (!status.connected)
        throw new StudioError(
          "Arcade is unavailable. You can still download the HTML.",
        );
      const title = action.title;
      const { projectId } = z
        .object({ projectId: id })
        .parse(await request(prefix + "/projects", { title }));
      try {
        await request(
          prefix + "/projects/" + projectId + "/game",
          { title, entryFile: "index.html", files, replaceFiles: true },
          "PUT",
        );
      } catch {
        return { projectId, incomplete: true };
      }
      return { projectId };
    }
    case "quote":
    case "generate": {
      const { prompt, modelKey, inputItemIds } = action;
      const payload = {
        prompt,
        modelKey,
        inputItemIds,
        settings: action.settings ?? {},
        operation:
          action.operation ?? (inputItemIds.length ? "transform" : "generate"),
      };
      const quote = z
        .object({ estimatedCredits: z.number().nonnegative() })
        .parse(await request("/canvas/quote", payload));
      if (action.op === "quote") return quote;
      if (quote.estimatedCredits !== action.approvedCredits)
        throw new StudioError(
          "The estimate changed. Request a new estimate before generating.",
        );
      return job.parse(
        await request("/canvas/generations", {
          ...payload,
          requestId: action.requestId,
        }),
      );
    }
  }
}
