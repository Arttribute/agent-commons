import { useRef, useState } from "react";
import {
  Music2,
  AudioLines,
  Box,
  Cable,
  Clapperboard,
  Cpu,
  Gamepad2,
  Globe,
  ImageIcon,
  Layers,
  PenLine,
  Shapes,
  Sparkles,
  X,
} from "lucide-react";
import { boards, type Project } from "@/lib/code-lab/project";
import { guessPlan } from "@/lib/code-lab/studio";
import {
  plans,
  surfaceLabels,
  type Creation,
  type Surface,
} from "@/lib/code-lab/studio-schema";

const kits = {
  blink: "Blinking light",
  switch: "Button and light",
  wave: "Waving robot",
  walk: "Walking robot",
  rover: "Distance sensing rover",
  arm: "Servo arm",
  pico: "Pico dimmer",
  "pico-button": "Pico button",
};
const creative = [
  ["game", Gamepad2, "Game", "Use your character in a playable game"],
  ["web", Globe, "Web page", "Build an interactive page"],
  ["video", Clapperboard, "Video", "Plan shots and edit the timeline"],
  ["image", ImageIcon, "Image", "Prepare a realistic render with a reference"],
  ["audio", AudioLines, "Speech", "Narrate your captions or a script"],
  ["music", Music2, "Music", "Compose a soundtrack for the project"],
] as const;
export function StudioMenu({
  root,
  paused,
  create,
}: {
  root: Project;
  paused: boolean;
  create: (op: Creation) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [plan, choose] = useState<Creation["plan"]>();
  const [issue, warn] = useState("");
  const physical = !!boards[root.board].pins.length;
  const hasInk = !!root.sketch?.length;
  function make(target: Creation["target"]) {
    if (
      (target === "sketch" && hasInk) ||
      (target === "model" && hasInk && root.model) ||
      (target === "circuit" && root.device && plan)
    ) {
      if (
        !window.confirm(
          "Replace the existing " +
            target +
            "? You can undo this. Use the project tabs to open it without replacing it.",
        )
      )
        return;
    }
    try {
      create({ target, ...(target === "circuit" ? { plan } : {}) });
      dialog.current?.close();
    } catch (e) {
      warn(
        e instanceof Error && e.name !== "ZodError"
          ? e.message
          : "This version is too large or incomplete. Try a smaller selection.",
      );
    }
  }
  const actions = [
    [
      "model",
      Box,
      "3D model",
      hasInk
        ? "Turn this drawing into editable parts"
        : "Start with editable shapes",
    ],
    [
      "circuit",
      Cpu,
      "Circuit",
      physical
        ? "Connect the model to this board"
        : "Open wiring, code and simulation",
    ],
    ...creative,
    ...(hasInk
      ? [
          [
            "refine",
            Sparkles,
            "Clean up strokes",
            "Refine the drawing in place",
          ] as const,
        ]
      : []),
    ...(root.model?.items.length
      ? [
          [
            "sketch",
            PenLine,
            "Front view",
            "Project the 3D parts onto the sketch",
          ] as const,
        ]
      : []),
  ] as const;
  return (
    <>
      <button
        className="studio-btn bg-teal-50 text-teal-900"
        disabled={paused}
        aria-label="Create from project"
        onClick={() => {
          warn("");
          choose(undefined);
          dialog.current?.showModal();
        }}
      >
        <Shapes size={16} />
        Create
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(94vw,590px)] max-h-[90dvh] rounded-2xl p-5 shadow-2xl backdrop:bg-black/30"
      >
        <header className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Create from this project</h2>
          <button
            aria-label="Close create"
            className="lab-tool"
            onClick={() => dialog.current?.close()}
          >
            <X size={16} />
          </button>
        </header>
        <p className="mt-1 mb-4 text-sm text-stone-500">
          Keep your work together. Switch views at any time or describe a change
          to Copilot.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {actions.map(([target, Icon, label, desc]) => (
            <button
              key={target}
              disabled={paused}
              className="flex gap-3 rounded-xl border border-stone-200 p-3 text-left hover:border-teal-600 hover:bg-teal-50"
              onClick={() => make(target)}
            >
              <Icon size={19} className="mt-0.5 shrink-0 text-teal-700" />
              <span>
                <strong className="font-semibold">{label}</strong>
                <span className="mt-1 block text-xs text-stone-500">
                  {desc}
                </span>
              </span>
            </button>
          ))}
        </div>
        {!physical && (
          <label className="mt-4 flex flex-wrap items-center gap-2 text-xs font-medium">
            Circuit starter
            <select
              className="min-w-0 flex-1 rounded-md border border-stone-200 p-2"
              value={plan ?? ""}
              onChange={(e) =>
                choose((e.target.value as Creation["plan"]) || undefined)
              }
            >
              <option value="">
                {root.device
                  ? "Use current board"
                  : "Suggested · " + kits[guessPlan(root)]}
              </option>
              {plans.map((k) => (
                <option key={k} value={k}>
                  {kits[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        {issue && (
          <p role="alert" className="mt-2 text-red-700">
            {issue}
          </p>
        )}
      </dialog>
    </>
  );
}

export function StudioTabs({
  root,
  go,
  sketching,
  paused,
  mode,
}: {
  root: Project;
  go: (s: Surface, target?: Creation["target"] | "schematic") => void;
  sketching: boolean;
  paused: boolean;
  mode: string;
}) {
  const active = root.studio?.open ?? "home";
  const hardware = root.device
    ? "circuit"
    : boards[root.board].pins.length
      ? "home"
      : undefined;
  const model = hardware ?? (root.board === "model" ? "home" : "model");
  const hasHome =
    !boards[root.board].pins.length &&
    root.board !== "sketch" &&
    (root.board !== "model" || !!root.device);
  const tabs = [
    ["home", "sketch", PenLine, "Sketch", sketching],
    ...(hasHome
      ? [["home", Layers, boards[root.board].name] as const].map(
          ([k, i, t]) =>
            [k, undefined, i, t, active === "home" && !sketching] as const,
        )
      : []),
    ...(hardware
      ? [
          [
            hardware,
            "circuit",
            Cpu,
            "Circuit",
            active === hardware &&
              !sketching &&
              (mode === "Circuit" || mode === "Parts list"),
          ] as const,
          [
            hardware,
            "schematic",
            Cable,
            "Schematic",
            active === hardware && !sketching && mode === "Schematic",
          ] as const,
        ]
      : []),
    ...(root.model
      ? [
          [
            model,
            "model",
            Box,
            "3D model",
            active === model && !sketching && (!hardware || mode === "3D"),
          ] as const,
        ]
      : []),
    ...creative
      .filter(([k]) => root.studio?.[k])
      .map(
        ([k, I]) =>
          [
            k,
            undefined,
            I,
            surfaceLabels[k],
            k === active && !sketching,
          ] as const,
      ),
  ] as const;
  return (
    <nav
      aria-label="Project views"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-stone-200 bg-white px-3 py-1"
    >
      {tabs.map(([key, kind, Icon, label, current]) => (
        <button
          className="studio-btn"
          aria-current={current ? "page" : undefined}
          key={label}
          disabled={paused}
          onClick={() => go(key, kind)}
        >
          <Icon size={14} />
          {label}
        </button>
      ))}
    </nav>
  );
}
