import { useEffect, useRef } from "react";
import { ComposerSurface, ComposerTextArea } from "@agent-commons/ui";
import {
  ArrowUp,
  BookOpen,
  Cable,
  ChevronDown,
  FileCode2,
  Lightbulb,
  Plus,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { MenuItem, Popover } from "@/components/ui/popover";
import {
  boards,
  levels,
  type Assistance,
  type Work,
} from "@/lib/code-lab/project";
import { isArtifact } from "@/lib/code-lab/studio";
import { surfaceLabels } from "@/lib/code-lab/studio-schema";
import { levelText } from "@/lib/code-lab/assistance";

export function CoachComposer({
  work,
  sketching,
  design,
  level,
  ceiling,
  choose,
  target,
  focusOn,
  value,
  edit,
  ask,
  busy,
  stop,
  output,
  expanded,
}: {
  work: Work;
  sketching: boolean;
  design: boolean;
  level: Assistance;
  ceiling: Assistance;
  choose: (level: Assistance) => void;
  target: string;
  focusOn: (target: string) => void;
  value: string;
  edit: (value: string) => void;
  ask: () => void;
  busy: boolean;
  stop: () => void;
  output: boolean;
  expanded: boolean;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const board = boards[work.project.board];
  const surface = work.project.studio?.open ?? "home";
  const artifact = isArtifact(surface)
    ? surfaceLabels[surface].toLowerCase()
    : "";
  const hardware = !artifact && board.pins.length > 0;
  const subject = sketching
    ? "sketch"
    : artifact
      ? artifact
      : design
        ? "3D model"
        : hardware
          ? "circuit"
          : work.project.board === "notebook"
            ? "notebook"
            : "code";
  const topics = [
    { label: "Step " + (work.step + 1), icon: BookOpen },
    {
      label: sketching
        ? "Sketch board"
        : artifact
          ? surfaceLabels[surface]
          : design
            ? "3D model"
            : board.file,
      icon: FileCode2,
    },
    ...(hardware ? [{ label: "Circuit wiring", icon: Cable }] : []),
    ...(output
      ? [
          {
            label: hardware ? "Serial monitor" : "Latest output",
            icon: Terminal,
          },
        ]
      : []),
  ];
  useEffect(() => {
    if (expanded && target) input.current?.focus();
  }, [target, expanded]);
  const disabled = level === "off";
  const limit = 1500 - (target ? target.length + 3 : 0);
  const sendable = Boolean(value.trim()) && value.length <= limit && !disabled;
  return (
    <form
      className="shrink-0 p-3 pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (sendable && !busy) ask();
      }}
    >
      <ComposerSurface>
        {target && (
          <div className="px-3 pt-2.5">
            <button
              aria-label={"Remove focus on " + target}
              title={"Remove focus on " + target}
              type="button"
              onClick={() => focusOn("")}
              className="flex max-w-full items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-xs text-stone-700 hover:bg-stone-100"
            >
              <span className="truncate">{target}</span>
              <X size={12} className="shrink-0" />
            </button>
          </div>
        )}
        <ComposerTextArea
          ref={input}
          aria-label="Question for copilot"
          placeholder={
            disabled
              ? "Choose an assistance level"
              : target
                ? "Ask about your selection…"
                : "Ask about this " + subject + "…"
          }
          rows={2}
          maxLength={1500}
          value={value}
          disabled={disabled}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (sendable && !busy) ask();
            }
          }}
        />
        {value.length > limit && (
          <p className="px-3 pb-1 text-xs text-red-700">
            Shorten your message by {value.length - limit} characters.
          </p>
        )}
        <div className="ac-composer-controls">
          <Popover
            side="top"
            className="min-w-48 p-1"
            trigger={({ toggle, open }) => (
              <button
                type="button"
                title="Choose what to focus on"
                aria-label="Choose what to focus on"
                aria-expanded={open}
                onClick={toggle}
                disabled={disabled}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-stone-200 text-stone-600 hover:bg-stone-100"
              >
                <Plus size={17} />
              </button>
            )}
          >
            {({ close }) => (
              <>
                <p className="px-2.5 py-1.5 text-xs font-medium text-stone-500">
                  Focus on
                </p>
                {topics.map(({ label, icon }) => (
                  <MenuItem
                    key={label}
                    icon={icon}
                    active={label === target}
                    onClick={() => {
                      focusOn(label);
                      close();
                      input.current?.focus();
                    }}
                  >
                    {label}
                  </MenuItem>
                ))}
              </>
            )}
          </Popover>
          <label className="relative flex min-w-0 items-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100 focus-within:ring-2 focus-within:ring-stone-400">
            <Lightbulb size={14} />
            {levelText[level]}
            <ChevronDown size={12} />
            <select
              aria-label="Assistance"
              value={level}
              disabled={busy}
              className="absolute inset-0 h-full w-full opacity-0"
              onChange={(e) => choose(e.target.value as Assistance)}
            >
              {levels.slice(0, levels.indexOf(ceiling) + 1).map((l) => (
                <option value={l} key={l}>
                  {levelText[l]}
                </option>
              ))}
            </select>
          </label>
          {busy ? (
            <button
              key="stop"
              type="button"
              aria-label="Stop response"
              title="Stop response"
              className="ac-composer-send ml-auto grid place-items-center"
              onClick={stop}
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              disabled={!sendable}
              className="ac-composer-send ml-auto grid place-items-center"
              aria-label="Ask copilot"
              title="Send message"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </ComposerSurface>
    </form>
  );
}
