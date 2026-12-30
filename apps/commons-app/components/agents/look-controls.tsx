"use client";

import { useMemo } from "react";

import { Check, Dices, Pipette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { avatarView, characters, colors, faceColors, faces, inkFor, presetLook, shuffleLook, type Character } from "@/lib/agent-look";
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
            option === value ? "border-foreground bg-foreground text-background" : "border-border bg-background hover:bg-muted")}>
          {option === "body" ? "Full body" : labelOf(option)}
        </button>
      ))}
    </div>
  );
}

export function AvatarViewPicker({ look, onChange }: { look: Character; onChange: (look: Character) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
      <span className="text-muted-foreground">Show everywhere</span>
      <Choices label="Avatar view" value={avatarView(look)} options={["face", "body"] as const}
        onChange={(view) => onChange({ ...look, view })} />
    </div>
  );
}

function ColorRow({ label, palette, value, onChange, compact }: {
  label: "Face color" | "Accent"; palette: Record<string, string>; value: string;
  onChange: (color: string) => void; compact: boolean;
}) {
  const face = label === "Face color";
  const options = Object.entries(palette);
  const selected = options.find(([, color]) => color === value.toLowerCase())?.[0];
  const swatch = "flex h-7 w-7 items-center justify-center rounded-full border border-foreground/25";
  const ring = "ring-1 ring-foreground ring-offset-2 ring-offset-background";
  const contrast = (color: string) => inkFor(color) === colors.Ink ? "text-black" : "text-white";
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{selected ?? value.toUpperCase()}</span>
      </div>
      <div role="group" aria-label={face ? "Recommended face colors" : label}
        className={cn("grid grid-cols-5 gap-1", !compact && "sm:grid-cols-10")}>
        {options.map(([name, color]) => (
          <button key={name} type="button" aria-pressed={selected === name} aria-label={face ? name + " face" : name} title={name}
            onClick={() => onChange(color)} className="flex min-h-9 items-center justify-center rounded-full">
            <span style={{ backgroundColor: color }} className={cn(swatch, contrast(color), selected === name && ring)}>
              {selected === name && <Check className="h-4 w-4" />}
            </span>
          </button>
        ))}
        <label title={face ? "Custom face color" : "Custom accent"}
          className="relative flex min-h-9 cursor-pointer items-center justify-center rounded-full focus-within:ring-2 focus-within:ring-ring">
          <span style={{ backgroundColor: selected ? undefined : value }}
            className={cn(swatch, selected ? "border-dashed" : [contrast(value), ring])}>
            <Pipette className="h-4 w-4" />
          </span>
          <input type="color" aria-label={face ? "Face color" : "Custom accent"} value={value}
            onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>
    </div>
  );
}

// The drawings stand on their own. Mark the selection below the artwork.
const tile = "relative flex aspect-square min-w-0 items-center justify-center p-1 transition-transform motion-safe:hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const selection = <Check aria-hidden="true" className="pointer-events-none absolute -bottom-2.5 left-1/2 size-3.5 -translate-x-1/2 text-foreground" strokeWidth={3} />;

export function LookControls({ look, onChange, compact = false, section }: {
  look: Character; onChange: (look: Character) => void; compact?: boolean;
  section?: "face" | "character" | "extras";
}) {
  const presets = useMemo(() => characters.map((preset) => ({
    ...presetLook(preset), paper: look.paper, accent: look.accent,
  })), [look.paper, look.accent]);
  const previews = useMemo(() => faces.map((face) => ({
    ...presetLook("plain"), face, paper: look.paper, accent: look.accent,
  })), [look.paper, look.accent]);
  const set = (change: Partial<Character>) => onChange({ ...look, ...change });
  return (
    <div className="space-y-4 text-sm">
      {(!section || section === "character") && <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-medium">Character</span>
          <Button type="button" variant="ghost" size="sm" className="h-9 gap-1.5 text-xs" onClick={() => set({ ...shuffleLook(), paper: look.paper })}>
            <Dices strokeWidth={1.75} className="h-4 w-4" /> Shuffle
          </Button>
        </div>
        <div role="group" aria-label="Character" className="grid grid-cols-5 gap-x-2 gap-y-3 pb-2">
          {presets.map((character) => (
            <button type="button" key={character.preset} aria-label={labelOf(character.preset)} title={labelOf(character.preset)}
              aria-pressed={look.preset === character.preset} className={tile} onClick={() => set(character)}>
              <CharacterCanvas look={character} view="body" live={false} />
              {look.preset === character.preset && selection}
            </button>
          ))}
        </div>
      </div>}
      {(!section || section === "face") && <div>
        {!section && <div className="mb-2 font-medium">Face</div>}
        <div role="group" aria-label="Face" className="grid grid-cols-7 gap-1.5 pb-2">
          {previews.map((preview) => (
            <button type="button" key={preview.face} aria-label={labelOf(preview.face)} title={labelOf(preview.face)} aria-pressed={look.face === preview.face}
              className={cn(tile, "p-0.5")} onClick={() => set({ face: preview.face })}>
              <CharacterCanvas look={preview} live={false} />
              {look.face === preview.face && selection}
            </button>
          ))}
        </div>
      </div>}
      {(!section || section === "face") && <ColorRow label="Face color" palette={faceColors} value={look.paper} compact={compact} onChange={(paper) => set({ paper })} />}
      {(!section || section === "character") && <ColorRow label="Accent" palette={colors} value={look.accent} compact={compact} onChange={(accent) => set({ accent })} />}
      {(!section || section === "extras") && <details open={section === "extras"} className="group">
        <summary className={section ? "hidden" : "cursor-pointer py-1 font-medium"}>Accessories and motion</summary>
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
      </details>}
    </div>
  );
}
