import { activeProject, isArtifact } from "@/lib/code-lab/studio";
import { surfaceLabels } from "@/lib/code-lab/studio-schema";
import { languageOf, languageInfo } from "@/lib/code-lab/languages";
import { SketchPreview } from "./sketch-art";
import { commandDetails, commandLabel } from "@/lib/code-lab/commands";
import { shapes, template, suggestedKit, effects } from "@/lib/code-lab/model";
import { Check, ChevronDown, Play, X } from "lucide-react";
import {
  boards,
  colors,
  partName,
  type Project,
  type Wire,
} from "@/lib/code-lab/project";
import { terminalName, wireColor } from "@/lib/code-lab/wiring";
import { reviewChanges } from "@/lib/code-lab/review";
import type { Proposal } from "@/lib/code-lab/assistance";

function label(w: Wire, p: Project) {
  const path = [w.from, w.to]
    .map((s) => terminalName(s, p.components))
    .join(" → ");
  const bends = w.via?.length;
  return (
    path + (bends ? " · " + bends + (bends === 1 ? " bend" : " bends") : "")
  );
}
export function CoachReview({
  base,
  change,
  fresh,
  approve,
  dismiss,
}: {
  base: Project;
  change: Proposal;
  fresh: boolean;
  approve: () => void;
  dismiss: () => void;
}) {
  if (change.command) {
    const label = commandLabel(change.command, change.recipient);
    return (
      <section
        aria-label="Copilot proposal"
        className="rounded-xl border border-stone-200 p-3 text-xs shadow-xs"
      >
        <h4 className="font-semibold">{label}</h4>
        <div className="my-2 max-h-48 space-y-1 overflow-y-auto whitespace-pre-wrap text-stone-700">
          {commandDetails(change.command).map((detail, i) => (
            <p key={i}>{detail}</p>
          ))}
        </div>
        {!fresh && (
          <p className="mb-2 text-amber-800">
            Your project or permissions changed. Ask again to update this
            action.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {fresh && (
            <button
              className="rounded-lg bg-slate-950 px-3 py-2 font-medium text-white"
              onClick={approve}
            >
              Confirm {label.toLowerCase()}
            </button>
          )}
          <button
            className="rounded-lg px-2 py-2 hover:bg-stone-100"
            onClick={dismiss}
          >
            Dismiss
          </button>
        </div>
      </section>
    );
  }
  const result = change.project;
  base = activeProject(base);
  const next = activeProject(result);
  const surface = result.studio?.open ?? "home";
  const artifact = isArtifact(surface) ? result.studio?.[surface] : undefined;
  const { added, removed, partsChanged, codeChanged, blocksRemoved } =
    reviewChanges(base, next);
  const oldModel =
    base.model ??
    (next.model ? template(suggestedKit(base.components)) : undefined);
  const remaining = next.model?.items.map((p) => p.name) ?? [];
  const missing =
    next.model &&
    oldModel?.items.filter(({ name }) => {
      const index = remaining.indexOf(name);
      if (index < 0) return true;
      remaining.splice(index, 1);
      return false;
    });
  const edits =
    next.model?.items.flatMap((item, i) => {
      const old = oldModel?.items[i];
      if (JSON.stringify(item) === JSON.stringify(old)) return [];
      return [{ item, i, old }];
    }) ?? [];
  const lines = next.code.split("\n").length;
  return (
    <section
      className="rounded-xl border border-stone-200 bg-white text-xs text-stone-700 shadow-xs"
      aria-label="Copilot proposal"
    >
      <header className="flex items-center justify-between border-b border-stone-100 px-3 py-2.5 font-medium text-stone-900">
        Review changes
        {change.run && (
          <span className="flex items-center gap-1 text-[11px] font-normal text-stone-500">
            <Play size={12} />
            Run after approval
          </span>
        )}
      </header>
      <div className="space-y-2 px-3 py-2.5 leading-5">
        {change.annotation && (
          <p>
            <strong>Add a note</strong> · {change.annotation}
          </p>
        )}
        {change.target && (
          <p className="font-semibold">
            {change.target === "refine"
              ? "Clean up sketch"
              : change.target === "sketch"
                ? "Replace drawing with a front view"
                : surfaceLabels[change.target]}
          </p>
        )}
        {artifact && change.target && (
          <div className="rounded-md bg-stone-100 p-2">
            <strong>{artifact.title}</strong>
            {"source" in artifact && (
              <details>
                <summary>
                  Inspect source · {artifact.source.length} characters
                </summary>
                <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all">
                  {artifact.source}
                </pre>
              </details>
            )}
            {"prompt" in artifact && <p className="mt-2">{artifact.prompt}</p>}
            {surface === "video" &&
              result.studio?.video?.shots.map((s, i) => (
                <p key={i}>
                  {i + 1} · {s.seconds}s · {s.caption}
                </p>
              ))}
            <p className="mt-2 text-stone-500">
              Opens an editable local draft. Nothing is published or charged.
            </p>
          </div>
        )}
        {JSON.stringify(base.library) !== JSON.stringify(next.library) && (
          <div className="space-y-1">
            <strong>Component palette</strong>
            {base.library
              ?.filter((d) => !next.library?.some((n) => n.name === d.name))
              .map((d) => <p key={d.name}>Remove {d.name}</p>)}
            {next.library
              ?.filter(
                (d) =>
                  !base.library?.some(
                    (n) => JSON.stringify(n) === JSON.stringify(d),
                  ),
              )
              .map((d) => (
                <div key={d.name}>
                  <p>
                    {d.name} · {d.behavior} · {d.shape}
                  </p>
                  <p className="text-stone-600">
                    {d.terminals
                      .map(
                        (t) =>
                          t.id +
                          " → " +
                          t.role +
                          " (" +
                          t.edge +
                          " " +
                          t.slot +
                          ")",
                      )
                      .join(", ")}
                  </p>
                  {d.description && <p>{d.description}</p>}
                </div>
              ))}
          </div>
        )}
        {next.sketch &&
          JSON.stringify(next.sketch) !== JSON.stringify(base.sketch) && (
            <div>
              <p className="font-semibold">
                Sketch · {next.sketch.length} objects
              </p>
              {base.sketch
                ?.filter((e) => !next.sketch?.some((n) => n.id === e.id))
                .map((e) => (
                  <p className="text-amber-900" key={e.id}>
                    Remove {e.text || e.id}
                  </p>
                ))}
              <SketchPreview items={next.sketch} />
            </div>
          )}
        {next.boardAt &&
          JSON.stringify(base.boardAt) !== JSON.stringify(next.boardAt) && (
            <p>
              Move board to {next.boardAt.x}, {next.boardAt.y}
            </p>
          )}
        {!!missing?.length && (
          <p className="max-h-24 overflow-y-auto text-amber-900">
            Removed or renamed · {missing.map((p) => p.name).join(", ")}
          </p>
        )}
        {oldModel &&
          next.model &&
          oldModel.items.length > next.model.items.length && (
            <p className="text-amber-900">
              Shape count drops from {oldModel.items.length} to{" "}
              {next.model.items.length}. Review the replacement before applying
              it.
            </p>
          )}
        {next.model && oldModel && oldModel.name !== next.model.name && (
          <p>
            Model · {oldModel.name} → {next.model.name}
          </p>
        )}
        {edits.length > 0 && (
          <details open>
            <summary className="cursor-pointer font-medium">
              3D shapes · {edits.length}
            </summary>
            <ul className="max-h-52 space-y-2 overflow-y-auto pt-1">
              {edits.map(({ item, i, old }) => (
                <li key={i}>
                  <p className="flex items-center gap-2 font-medium">
                    <span
                      className="h-3 w-3 rounded-full border border-black/10"
                      style={{ background: item.color }}
                    />
                    {old ? "Edit" : "Add"} {i + 1}. {item.name} ·{" "}
                    {shapes[item.shape]}
                  </p>
                  <p>
                    Size {item.size.join(" × ")} mm · {item.color}
                  </p>
                  <p>
                    Position {item.position.join(", ")} mm · Rotation{" "}
                    {item.rotation.join("°, ")}°
                  </p>
                  {item.pivot && <p>Pivot · {item.pivot.join(", ")} mm</p>}
                  {item.opened && !old?.opened && <p>Open individual pieces</p>}
                  {!item.parent && old?.parent && <p>Detach from parent</p>}
                  {!item.motion && old?.motion && <p>Remove motion</p>}
                  {item.metal !== undefined && <p>Metallic · {item.metal}</p>}
                  {item.bevel !== undefined && (
                    <p>Corner radius · {item.bevel} mm</p>
                  )}
                  {item.luminous !== old?.luminous && (
                    <p>Glow · {item.luminous ? "on" : "off"}</p>
                  )}
                  {item.parent && (
                    <p>
                      Attached to {item.parent}.{" "}
                      {next.model?.items[item.parent - 1]?.name}
                    </p>
                  )}
                  {item.motion && (
                    <p>
                      {effects[item.motion.effect]} ·{" "}
                      {item.motion.axis.toUpperCase()}
                      {item.motion.reverse ? " reversed" : ""} ·{" "}
                      {item.motion.signal} {item.motion.channel + 1}
                      {item.motion.drive && " · Show travel"}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        {next.wires && (
          <details open={Boolean(added.length + removed.length)}>
            <summary className="flex cursor-pointer items-center justify-between gap-1 font-medium">
              {added.length + removed.length
                ? "Wiring · " +
                  added.length +
                  " added, " +
                  removed.length +
                  " removed"
                : "Current wiring · " + next.wires.length + " connections"}
              <ChevronDown size={14} />
            </summary>
            <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto text-[11px] leading-4">
              {(added.length + removed.length
                ? [...removed, ...added]
                : next.wires
              ).map((wire, i) => {
                const gone = removed.includes(wire);
                return (
                  <p
                    key={i}
                    className={
                      "flex items-start gap-2 " +
                      (gone ? "text-stone-500 line-through" : "")
                    }
                  >
                    <span
                      className="mt-1.5 h-1 w-3 shrink-0 rounded"
                      style={{ background: colors[wireColor(wire)] }}
                    />
                    <span>
                      {gone ? "Remove " : added.includes(wire) ? "Add " : ""}
                      {label(wire, gone ? base : next)}
                    </span>
                  </p>
                );
              })}
            </div>
          </details>
        )}
        {partsChanged && (
          <details open>
            <summary className="cursor-pointer font-medium">
              Proposed parts · {next.components.length}
            </summary>
            <ul>
              {next.components.map((c, i) => (
                <li key={i}>
                  {i + 1}. {partName(c)}
                  {c.kind === "sonar"
                    ? " · " + c.value + " cm"
                    : c.kind === "dial"
                      ? " · " + c.value + "%"
                      : c.kind === "button"
                        ? c.value
                          ? " · pressed"
                          : " · released"
                        : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
        {blocksRemoved && (
          <p className="text-amber-800">
            The program will change. Recognized steps stay editable as blocks.
            Other lines open in Code.
          </p>
        )}
        {codeChanged ? (
          <details open>
            <summary className="flex cursor-pointer items-center justify-between gap-2">
              <span className="font-medium">
                {languageOf(base) !== languageOf(next)
                  ? "Switch to"
                  : "Replace"}{" "}
                {next.board === "notebook"
                  ? boards[next.board].file
                  : languageInfo[languageOf(next)].file}{" "}
                · {lines} {lines === 1 ? "line" : "lines"}
              </span>
              <ChevronDown size={14} />
            </summary>
            <pre className="mt-2 max-h-52 overflow-auto rounded-lg bg-slate-950 p-3 text-[12px] whitespace-pre-wrap leading-5 text-slate-100">
              {next.code}
            </pre>
          </details>
        ) : (
          next.board !== "model" && (
            <p className="text-stone-500">Use current code</p>
          )
        )}
        {!fresh && (
          <p className="text-amber-800">
            Your project, step or assistance changed. Ask again for an updated
            suggestion.
          </p>
        )}
      </div>
      <footer className="flex flex-wrap gap-1 border-t border-stone-100 p-2">
        {fresh && (
          <button
            className="flex items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-2 font-medium text-white hover:bg-slate-800"
            onClick={approve}
          >
            <Check size={14} />
            {change.run
              ? next.board === "model"
                ? "Apply and preview"
                : "Apply and run"
              : "Apply changes"}
          </button>
        )}
        <button
          className="flex items-center gap-1.5 rounded-lg px-3 py-2 hover:bg-stone-100"
          onClick={dismiss}
        >
          <X size={13} />
          Dismiss
        </button>
      </footer>
    </section>
  );
}
