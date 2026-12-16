import type { PartDefinition } from "./part-definition.ts";
import { librarySchema } from "./part-definition.ts";
import { projectSchema, type Project } from "./project.ts";

// Instances embed their definition so a downloaded project is self-contained.
// Replacing a design updates matching instances only inside this project.
export function saveDefinition(
  project: Project,
  draft: PartDefinition,
  original?: string,
): Project {
  const library = [...(project.library ?? [])];
  const index = library.findIndex((p) => p.name === original);
  if (index < 0) library.push(draft);
  else library[index] = draft;
  const check = librarySchema.safeParse(library);
  if (!check.success) throw Error(check.error.issues[0].message);
  const components = project.components.map((c, i) => {
    if (!original || c.definition?.name !== original) return c;
    if (c.definition.behavior !== draft.behavior)
      throw Error("Use Save a copy to change the behavior of a part in use.");
    const endpoints = new Set(project.wires?.flatMap((w) => [w.from, w.to]));
    if (
      c.definition.terminals.some(
        (t) =>
          endpoints.has(i + "." + t.id) &&
          !draft.terminals.some((d) => d.id === t.id && d.role === t.role),
      )
    ) {
      throw Error(
        "Disconnect the affected pins before renaming, removing or reassigning them. You can also save a copy.",
      );
    }
    return { ...c, definition: draft };
  });
  const next = projectSchema.safeParse({
    ...project,
    library: check.data,
    components,
  });
  if (!next.success)
    throw Error("This part is incompatible with the current board.");
  return next.data;
}
export function paletteDefinitions(project: Project, starter?: Project) {
  const items = new Map<string, PartDefinition>();
  for (const d of [...(starter?.library ?? []), ...(project.library ?? [])])
    items.set(d.name.toLowerCase(), d);
  return [...items.values()];
}
