import { Check, ChevronDown, Play, X } from "lucide-react";
import {
  boards,
  colors,
  parts,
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
  const next = change.project;
  const { added, removed, partsChanged, codeChanged, blocksRemoved } =
    reviewChanges(base, next);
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
                  {i + 1}. {parts[c.kind].name}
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
            This sketch replaces your blocks with text code.
          </p>
        )}
        {codeChanged ? (
          <details open>
            <summary className="flex cursor-pointer items-center justify-between gap-2">
              <span className="font-medium">
                Replace {boards[next.board].file} · {lines}{" "}
                {lines === 1 ? "line" : "lines"}
              </span>
              <ChevronDown size={14} />
            </summary>
            <pre className="mt-2 max-h-52 overflow-auto rounded-lg bg-slate-950 p-3 text-[12px] whitespace-pre-wrap leading-5 text-slate-100">
              {next.code}
            </pre>
          </details>
        ) : (
          <p className="text-stone-500">Use current code</p>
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
            {change.run ? "Apply and run" : "Apply changes"}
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
