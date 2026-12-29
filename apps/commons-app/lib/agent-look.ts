import type { FaceName } from "./commons-motion/face";
import { LOOKS, resolve, type Look, type LookPreset } from "./commons-motion/look.ts";

export const faces = ["sweet", "sly", "bolt", "cool", "square", "singer", "clever"] as const;
export const characters = Object.keys(LOOKS) as LookPreset[];
// Accent swatches from the commons-motion demo. The face has its own color.
export const colors = {
  Pink: "#ff2e88", Red: "#ef3e4a", Orange: "#ff7a1a", Yellow: "#ffc21a", Green: "#1fae62",
  Blue: "#2b7bff", Violet: "#8b5cf6", Ink: "#0d0b10", White: "#ffffff",
};
export const accents = Object.values(colors).slice(0, 7);
export type Character = {
  preset: LookPreset;
  face: FaceName;
  paper: string;
  accent: string;
  glasses: "none" | "square" | "shades";
  decoration: "none" | "halo" | "horns";
  bolts: boolean;
  finish: "clay" | "flat";
  tempo: "calm" | "steady" | "quick";
};

export function presetLook(preset: LookPreset): Character {
  const look = resolve({ preset });
  return {
    preset, face: look.face, paper: look.colors.paper, accent: look.colors.accent,
    glasses: look.glasses ?? "none", decoration: look.halo ? "halo" : look.horns ? "horns" : "none",
    bolts: look.bolts, finish: look.finish, tempo: "steady",
  };
}

/** The ZIP's plain look supplies the neutral resting face. Vary only the
 * accent and side, keeping them stable across devices and renames. */
export function defaultLook(id: string): Character {
  let hash = 2166136261;
  for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  const n = hash >>> 0;
  return { ...presetLook("plain"), accent: accents[n % accents.length] };
}

export type AvatarSide = "left" | "right";

/** Use the supplied character poses. For the neutral face the saved accent
 * determines the side, so creation previews and saved avatars always agree. */
export function avatarSide({ preset, face, accent }: Pick<Character, "preset" | "face" | "accent">): AvatarSide {
  if (preset !== "plain") return resolve({ preset }).build?.facing ?? "left";
  const index = face === "sweet" ? accents.indexOf(accent) : faces.indexOf(face);
  return index % 2 === 1 ? "right" : "left";
}

export function newAgentLook(): Character {
  return defaultLook(String(Math.random()));
}

/** Only the editor's Shuffle action opts into alternate faces. */
export function shuffleLook(): Character {
  return { ...newAgentLook(), face: faces[Math.floor(Math.random() * faces.length)] };
}

export function inkFor(paper: string) {
  const rgb = parseInt(paper.slice(1), 16);
  const light = 0.299 * (rgb >> 16) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);
  return light < 110 ? colors.White : colors.Ink;
}

export function motionLook(c: Character): Look {
  return {
    preset: c.preset, face: c.face, glasses: c.glasses === "none" ? null : c.glasses,
    halo: c.decoration === "halo", horns: c.decoration === "horns", bolts: c.bolts,
    colors: { paper: c.paper, accent: c.accent, lights: c.accent, ink: inkFor(c.paper) },
    finish: c.finish, tempo: { calm: 0.75, steady: 1, quick: 1.3 }[c.tempo],
  };
}

// The fragment carries the editable settings. Image-only clients request a
// still of the base character exported by commons-motion, without the fragment.
function still(preset: string, face: string) {
  return "/agent-face/" + (preset === "plain" ? face : preset) + ".png";
}
export function faceUrl(c: Character) {
  return still(c.preset, c.face) + "#v1-" + [c.preset, c.face, c.paper.slice(1), c.accent.slice(1), c.glasses,
    c.decoration, +c.bolts, c.finish, c.tempo].join("-");
}

// The API and local profiles use these built-in image paths, including in
// older records. A user upload with the same filename is still a photo.
const copilotIcon = /^(?:https?:\/\/(?:(?:www|staging)\.)?agentcommons\.io\/|\/?)(?:commons-copilot\.png|ac-icon\.svg)(?:[?#]|$)/i;

export function readLook(url?: string | null): Character | undefined {
  if (url && copilotIcon.test(url)) return presetLook("plain");
  if (!url?.startsWith("/agent-face/") || url.length > 128) return;
  const [image, value, extra] = url.split("#v1-");
  if (!value || extra !== undefined) return;
  const parts = value.split("-");
  const [preset, face, paper, accent, glasses, decoration, bolts, finish, tempo] = parts;
  if (parts.length !== 9 || image !== still(preset, face) || !characters.some((x) => x === preset) || !faces.some((x) => x === face)
    || ![paper, accent].every((color) => /^[a-f\d]{6}$/i.test(color))
    || !["none", "square", "shades"].includes(glasses) || !["none", "halo", "horns"].includes(decoration)
    || !["0", "1"].includes(bolts) || !["clay", "flat"].includes(finish) || !["calm", "steady", "quick"].includes(tempo)) return;
  return { preset, face, paper: "#" + paper, accent: "#" + accent, glasses, decoration, bolts: bolts === "1", finish, tempo } as Character;
}

export function portrait(src?: string | null) {
  if (!src || src.startsWith("/agent-face/") || copilotIcon.test(src) || /^(?:blob:|\/?placeholder\.svg(?:[?#]|$))/i.test(src)) return;
  return /^(?:https?:\/\/|\/(?!\/)|data:image\/(?:png|gif|jpeg|webp);base64,)/i.test(src) ? src : undefined;
}
