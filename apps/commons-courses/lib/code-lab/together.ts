import { z } from "zod";
import { projectSchema, type Project } from "./project.ts";
const key = z.string().regex(/^(?:[a-f0-9-]{36}|class-[a-f0-9]{24})$/);
const uuid = z.string().uuid();
export const shareMode = z.enum(["edit", "view", "closed"]);
export type ShareMode = z.infer<typeof shareMode>;
export const pointerSchema = z
  .object({
    view: z.string().max(45),
    x: z.number().min(-1e6).max(1e6),
    y: z.number().min(-1e6).max(1e6),
    world: z.boolean(),
    down: z.boolean(),
  })
  .strict();
export type Cursor = z.infer<typeof pointerSchema>;
const description = z.object({
  type: z.enum(["offer", "answer"]),
  sdp: z.string().min(1).max(9600),
});
const room = { key, tab: uuid };
const rev = z.number().int().min(0);
export const sharedAction = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create"),
    tab: uuid,
    lesson: z.string().max(70).optional(),
    workspace: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    project: projectSchema,
  }),
  z.object({ op: z.literal("join"), ...room }),
  z.object({
    op: z.literal("read"),
    ...room,
    rev,
    cursor: pointerSchema.nullable(),
  }),
  z.object({ op: z.literal("write"), ...room, rev, project: projectSchema }),
  z.object({ op: z.literal("mode"), ...room, mode: shareMode }),
  z.object({ op: z.literal("signal"), ...room, to: uuid, description }),
  z.object({ op: z.literal("leave"), ...room }),
]);
export type SharedAction = z.infer<typeof sharedAction>;
export type Peer = { tab: string; name: string; cursor?: Cursor | null };
export type SharedState = {
  lesson?: string;
  key: string;
  rev: number;
  mode: ShareMode;
  manages: boolean;
  project?: Project;
  peers?: Peer[];
  signals?: Record<string, z.infer<typeof description>>;
  ice?: RTCIceServer[];
  conflict?: boolean;
  paused?: boolean;
};
export function equal(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
export function sameContent(a: Project, b: Project) {
  const canonical = (p: Project) => ({
    ...p,
    studio: p.studio ? { ...p.studio, open: undefined } : undefined,
  });
  return a === b || equal(canonical(a), canonical(b));
}
const conflict = Symbol("conflict");
function delta(from: string, to: string) {
  let start = 0,
    end = 0;
  while (start < from.length && from[start] === to[start]) start++;
  while (
    end < Math.min(from.length, to.length) - start &&
    from.at(-end - 1) === to.at(-end - 1)
  )
    end++;
  return {
    start,
    end: from.length - end,
    value: to.slice(start, to.length - end),
  };
}
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
// Merge only independent changes. Numeric circuit terminals, model parents
// and wire sockets use indices, so never zip arrays after a structural edit.
function merge(
  base: unknown,
  local: unknown,
  remote: unknown,
  key = "",
): unknown {
  if (equal(local, remote) || equal(remote, base)) return local;
  if (equal(local, base)) return remote;
  if (key === "open") return local;
  if (
    (key === "code" ||
      key === "source" ||
      key === "prompt" ||
      key === "caption") &&
    typeof base === "string" &&
    typeof local === "string" &&
    typeof remote === "string"
  ) {
    const [a, b] = [delta(base, local), delta(base, remote)].sort(
      (a, b) => a.start - b.start,
    );
    if (a.start === b.start || a.end > b.start) throw conflict;
    return (
      base.slice(0, a.start) +
      a.value +
      base.slice(a.end, b.start) +
      b.value +
      base.slice(b.end)
    );
  }
  if (
    Array.isArray(local) &&
    Array.isArray(remote) &&
    (Array.isArray(base) || !base)
  ) {
    const old = Array.isArray(base) ? base : [];
    if (key === "sketch" || key === "annotations") {
      const ids = (list: { id: string }[]) => list.map((item) => item.id);
      const index = (list: { id: string }[]) =>
        new Map(list.map((item) => [item.id, item]));
      const b = index(old),
        l = index(local),
        r = index(remote);
      const common = (list: { id: string }[]) =>
        ids(list).filter((id) => b.has(id) && l.has(id) && r.has(id));
      const first = common(old),
        left = common(local),
        right = common(remote);
      if (!equal(first, left) && !equal(first, right) && !equal(left, right))
        throw conflict;
      const order = !equal(first, left)
        ? [...ids(local), ...ids(remote)]
        : [...ids(remote), ...ids(local)];
      return [...new Set(order)]
        .map((id) => merge(b.get(id), l.get(id), r.get(id)))
        .filter(Boolean);
    }
    if (
      !["items", "components", "wires", "shots"].includes(key) ||
      old.length !== local.length ||
      old.length !== remote.length
    )
      throw conflict;
    return old.map((entry, i) => merge(entry, local[i], remote[i]));
  }
  if (
    object(local) &&
    object(remote) &&
    (object(base) || (!base && key === "studio"))
  ) {
    const before = object(base) ? base : {};
    const entries = Array.from(
      new Set([
        ...Object.keys(before),
        ...Object.keys(remote),
        ...Object.keys(local),
      ]),
      (field) => [
        field,
        merge(before[field], local[field], remote[field], field),
      ],
    );
    return Object.fromEntries(
      entries.filter(([, value]) => value !== undefined),
    );
  }
  throw conflict;
}
export function inMyView(p: Project, mine: Project): Project {
  if (!p.studio) return p;
  const open = mine.studio?.open ?? "home";
  return {
    ...p,
    studio: {
      ...p.studio,
      open:
        open === "home" ||
        (open === "circuit"
          ? p.device
          : open === "model"
            ? p.model
            : p.studio[open])
          ? open
          : "home",
    },
  };
}
export function reconcile(
  base: Project,
  mine: Project,
  theirs: Project,
): Project | undefined {
  try {
    if (sameContent(base, mine)) return inMyView(theirs, mine);
    if (sameContent(base, theirs)) return mine;
    const next = projectSchema.safeParse(merge(base, mine, theirs));
    return next.success ? inMyView(next.data, mine) : undefined;
  } catch {
    return;
  }
}
