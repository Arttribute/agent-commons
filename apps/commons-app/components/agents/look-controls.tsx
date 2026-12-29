"use client";

import { useMemo } from "react";

import { Check, Dices, Pipette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { characters, colors, faces, presetLook, shuffleLook, type Character } from "@/lib/agent-look";
import { CharacterCanvas } from "./character";

export const labelOf = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export function Choices<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly T[]; onChange: (option: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((option) => (
        <button type="button" key={option} aria-pressed={option === value} onClick={() => onChange(option)}
          className={cn("min-h-9 rounded-lg border px-2.5 text-xs transition-colors",
            option === value ? "clay-solid border-foreground bg-foreground text-background" : "clay-control border-border bg-background hover:bg-muted")}>
          {labelOf(option)}
        </button>
      ))}
    </div>
  );
}

const presets = characters.map((preset) => presetLook(preset));
const tile = "clay-panel relative flex aspect-square min-w-0 items-center justify-center rounded-xl border border-border bg-muted p-1 transition-colors hover:border-foreground/40 aria-pressed:border-foreground aria-pressed:bg-background aria-pressed:ring-1 aria-pressed:ring-foreground";

export function LookControls({ look, onChange, compact = false }: {
  look: Character; onChange: (look: Character) => void; compact?: boolean;
}) {
  const previews = useMemo(() => faces.map((face) => ({
    ...presetLook("plain"), face, paper: look.paper, accent: look.accent,
  })), [look.paper, look.accent]);
  const set = (change: Partial<Character>) => onChange({ ...look, ...change });
  return (
    <div className="space-y-4 text-sm">
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-medium">Character</span>
          <Button type="button" variant="ghost" size="sm" className="h-9 gap-1.5 text-xs" onClick={() => onChange({ ...shuffleLook(), paper: look.paper })}>
            <Dices strokeWidth={1.75} className="h-4 w-4" /> Shuffle
          </Button>
        </div>
        <div role="group" aria-label="Character" className="grid grid-cols-5 gap-2">
          {presets.map((character) => (
            <button type="button" key={character.preset} aria-label={labelOf(character.preset)} title={labelOf(character.preset)}
              aria-pressed={look.preset === character.preset} className={tile} onClick={() => onChange({ ...character, paper: look.paper, accent: look.accent })}>
              <CharacterCanvas look={character} view="body" live={false} />
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-2 font-medium">Face</div>
        <div role="group" aria-label="Face" className="grid grid-cols-7 gap-1.5">
          {previews.map((preview) => (
            <button type="button" key={preview.face} aria-label={labelOf(preview.face)} title={labelOf(preview.face)} aria-pressed={look.face === preview.face}
              className={cn(tile, "rounded-lg p-0.5")} onClick={() => set({ face: preview.face })}>
              <CharacterCanvas look={preview} live={false} />
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1 font-medium">Accent</div>
        <div role="group" aria-label="Accent" className={cn("grid grid-cols-5 gap-1", !compact && "sm:grid-cols-10")}>
          {Object.entries(colors).map(([name, color]) => (
            <button key={name} type="button" aria-pressed={look.accent === color} aria-label={name} title={name}
              onClick={() => set({ accent: color })} className="flex min-h-9 items-center justify-center rounded-full">
              <span style={{ background: color }} className={cn("flex h-7 w-7 items-center justify-center rounded-full border border-foreground/25",
                name === "White" || name === "Yellow" ? "text-black" : "text-white",
                look.accent === color && "ring-1 ring-foreground ring-offset-2 ring-offset-background")}>
                {look.accent === color && <Check className="h-4 w-4" />}
              </span>
            </button>
          ))}
          <label title="Custom accent" className="relative flex min-h-9 cursor-pointer items-center justify-center rounded-full focus-within:ring-2 focus-within:ring-ring">
            <Pipette className="h-4 w-4" />
            <input type="color" aria-label="Custom accent" value={look.accent} onChange={(e) => set({ accent: e.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </label>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <label className="flex min-h-9 cursor-pointer items-center gap-2">
            <span className="font-medium">Face color</span>
            <input type="color" aria-label="Face color" value={look.paper} onChange={(e) => set({ paper: e.target.value })}
              className="h-7 w-9 cursor-pointer rounded-md border border-border bg-background px-1" />
          </label>
          {look.paper !== colors.White && <button type="button" onClick={() => set({ paper: colors.White })} className="text-xs underline underline-offset-4">Reset to white</button>}
        </div>
      </div>
      <details className="group">
        <summary className="cursor-pointer py-1 font-medium">Accessories and motion</summary>
        <div className="mt-2 grid gap-3">
          <div><p className="mb-1 text-xs text-muted-foreground">Glasses</p>
            <Choices label="Glasses" options={["none", "square", "shades"]} value={look.glasses} onChange={(glasses) => set({ glasses })} /></div>
          <div><p className="mb-1 text-xs text-muted-foreground">Headwear</p>
            <Choices label="Headwear" options={["none", "halo", "horns"]} value={look.decoration} onChange={(decoration) => set({ decoration })} /></div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={look.bolts} onChange={(e) => set({ bolts: e.target.checked })} /> Rivets</label>
          <div><p className="mb-1 text-xs text-muted-foreground">Finish</p>
            <Choices label="Finish" options={["clay", "flat"]} value={look.finish} onChange={(finish) => set({ finish })} /></div>
          <div><p className="mb-1 text-xs text-muted-foreground">Motion</p>
            <Choices label="Motion" options={["calm", "steady", "quick"]} value={look.tempo} onChange={(tempo) => set({ tempo })} /></div>
        </div>
      </details>
    </div>
  );
}
