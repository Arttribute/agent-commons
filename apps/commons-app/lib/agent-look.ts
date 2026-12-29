import type { FaceName } from "./commons-motion/face";
import type { Look, LookPreset } from "./commons-motion/look";

export const faces = ["sweet", "sly", "bolt", "cool", "square", "singer", "clever"] as const;
export const characters = ["plain", "angel", "devil", "auditor", "operator", "stargazer", "gamer", "suit", "musician", "host"] as const;
export const colors = {
  Mint: "#87e5c4", Sky: "#91c6ff", Peach: "#ffac87", Lilac: "#c2a8ff", Lemon: "#ffda66",
  Rose: "#ff9fbd", Aqua: "#77ddea", Lime: "#c2e574", Cloud: "#f9f9ff", Periwinkle: "#9eabff",
};
export const accents = ["#00886b", "#2154db", "#ee5324", "#713fc7", "#de8210", "#e82877", "#007ba3", "#53952f", "#ff3969", "#484bc5"];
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

export function presetLook(preset: LookPreset, index = characters.indexOf(preset)): Character {
  const face: Partial<Record<LookPreset, FaceName>> = {
    devil: "sly", operator: "bolt", stargazer: "bolt", gamer: "cool", suit: "square", musician: "singer", host: "clever",
  };
  return {
    preset, face: face[preset] ?? "sweet", paper: Object.values(colors)[index], accent: accents[index],
    glasses: preset === "host" ? "square" : preset === "gamer" ? "shades" : "none",
    decoration: preset === "angel" ? "halo" : preset === "devil" ? "horns" : "none",
    bolts: preset === "operator" || preset === "stargazer", finish: "clay", tempo: "steady",
  };
}

/** Existing image-free agents keep the same random choice on every device, even after a rename. */
export function defaultLook(id: string): Character {
  let hash = 2166136261;
  for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  const n = hash >>> 0;
  return { ...presetLook("plain", n % accents.length), face: faces[(n >>> 12) % faces.length] };
}

export function shuffleLook(): Character {
  return defaultLook(String(Math.random()));
}

export function inkFor(paper: string) {
  const rgb = parseInt(paper.slice(1), 16);
  const light = 0.299 * (rgb >> 16) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);
  return light < 110 ? "#faf8ff" : "#171521";
}

export function motionLook(c: Character): Look {
  return {
    preset: c.preset, face: c.face, glasses: c.glasses === "none" ? null : c.glasses,
    halo: c.decoration === "halo", horns: c.decoration === "horns", bolts: c.bolts,
    colors: { paper: c.paper, accent: c.accent, lights: c.accent, ink: inkFor(c.paper) },
    finish: c.finish, tempo: { calm: 0.75, steady: 1, quick: 1.3 }[c.tempo],
  };
}

// Use a versioned image URL so older clients that only know how to render
// an <img> still have a face. Only the options below may enter the renderer.
export const facePath = "/agent-face/v1-";
export function faceUrl(c: Character) {
  return facePath + [c.preset, c.face, c.paper.slice(1), c.accent.slice(1), c.glasses,
    c.decoration, +c.bolts, c.finish, c.tempo].join("-") + ".svg";
}

export function readLook(url?: string | null): Character | undefined {
  if (!url?.startsWith(facePath) || !url.endsWith(".svg") || url.length > 110) return;
  const parts = url.slice(facePath.length, -4).split("-");
  const [preset, face, paper, accent, glasses, decoration, bolts, finish, tempo] = parts;
  if (parts.length !== 9 || !characters.some((x) => x === preset) || !faces.some((x) => x === face)
    || ![paper, accent].every((color) => /^[a-f\d]{6}$/i.test(color))
    || !["none", "square", "shades"].includes(glasses) || !["none", "halo", "horns"].includes(decoration)
    || !["0", "1"].includes(bolts) || !["clay", "flat"].includes(finish) || !["calm", "steady", "quick"].includes(tempo)) return;
  return { preset, face, paper: "#" + paper, accent: "#" + accent, glasses, decoration, bolts: bolts === "1", finish, tempo } as Character;
}

export function portrait(src?: string | null) {
  if (!src || src.startsWith("/agent-face/") || /^(?:blob:|\/?(?:commons-copilot\.png|ac-icon\.svg|placeholder\.svg)(?:[?#]|$))/i.test(src)) return;
  return /^(?:https?:\/\/|\/(?!\/)|data:image\/(?:png|gif|jpeg|webp);base64,)/i.test(src) ? src : undefined;
}
