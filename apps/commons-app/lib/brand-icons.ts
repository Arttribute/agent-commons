import { createElement, type ComponentType } from "react";
import {
  SiGooglechat,
  SiGooglechatHex,
  SiGoogledocs,
  SiGoogledocsHex,
  SiGoogleforms,
  SiGoogleformsHex,
  SiGoogleslides,
  SiGoogleslidesHex,
  SiGoogletasks,
  SiGoogletasksHex,
  SiNotion,
  SiNotionHex,
  SiPostgresql,
  SiPostgresqlHex,
  SiStripe,
  SiStripeHex,
} from "@icons-pack/react-simple-icons";

export interface BrandIcon {
  icon: ComponentType<{ color?: string; size?: number | string; className?: string }>;
  /** Official brand color */
  hex: string;
  /** Near-black marks (GitHub, Notion) — render in the theme foreground so they survive dark mode */
  monochrome?: boolean;
}

// Local assets keep Tool views independent of third-party hosts. Use the
// catalog ID for built-in connectors, even when a label changes or is translated.
function mark(file: string, style = "", hex = "currentColor"): BrandIcon {
  return {
    hex,
    icon: ({ size = 20, className }) => createElement("img", {
      src: `/brand-icons/${file}`, alt: "", width: size, height: size,
      className: `shrink-0 object-contain ${style} ${className ?? ""}`,
      style: { width: size, height: size }, draggable: false,
    }),
  };
}

const slack = mark("slack-icon.svg");
const hubspot = mark("hubspot.svg");
const connectors: Record<string, BrandIcon> = {
  "google:gmail": mark("google-gmail.svg"),
  "google:drive": mark("google-drive.svg"),
  "oauth:zoom": mark("zoom.png"),
  "oauth:teams": mark("teams.png"),
  "google:meet": mark("google-meet.png"),
  "google:calendar": mark("google-calendar.svg"),
  "google:sheets": mark("google-sheets.svg"),
  "oauth:github": mark("github-icon.svg", "dark:invert"),
  "oauth:instagram": mark("instagram.svg"),
  "oauth:x": mark("x.svg", "dark:invert"),
  "oauth:canva": mark("canva.svg"),
  "oauth:slack": slack, "channel:slack": slack,
  "oauth:hubspot": hubspot, "oauth:hubspot-mcp": hubspot,
  "meeting:fireflies": mark("fireflies.png", "rounded-md"),
  "media:higgsfield": mark("higgsfield.png", "rounded-md"),
  "meeting:recall": mark("recall.png", "rounded-md"),
  "meeting:otter": mark("otter.png", "rounded-md"),
  "meeting:granola": mark("granola.png", "rounded-md"),
  "meeting:tldv": mark("tldv.png", "rounded-md"),
  "channel:discord": mark("discord.svg"),
  "mcp:deepwiki": mark("deepwiki.png", "rounded-md"),
  "mcp:linear": mark("linear-icon.svg", "dark:invert"),
  "mcp:aws-knowledge": mark("amazon.svg", "dark:rounded dark:bg-white dark:p-0.5"),
  "mcp:microsoft-learn": mark("microsoft.svg"),
  "mcp:cloudflare-docs": mark("cloudflare.svg"),
};

export function connectorBrand(id: string) {
  return Object.hasOwn(connectors, id) ? connectors[id] : undefined;
}

const googleAccount = mark("google-icon.svg");
export function accountBrand(provider: string) {
  if (["google", "google_workspace", "google_oauth"].includes(provider)) return googleAccount;
  return connectorBrand("oauth:" + (provider === "twitter" ? "x" : provider.replaceAll("_", "-")));
}

const BRAND_MATCHERS: Array<{ pattern: RegExp; brand: BrandIcon }> = [
  { pattern: /gmail/, brand: connectors["google:gmail"] },
  { pattern: /google[\s_-]?drive/, brand: connectors["google:drive"] },
  { pattern: /\bzoom\b/, brand: connectors["oauth:zoom"] },
  { pattern: /\bmicrosoft[\s_-]?teams\b/, brand: connectors["oauth:teams"] },
  { pattern: /google[\s_-]?meet\b/, brand: connectors["google:meet"] },
  { pattern: /google[\s_-]?calendar/, brand: connectors["google:calendar"] },
  { pattern: /google[\s_-]?sheets?|spreadsheet/, brand: connectors["google:sheets"] },
  { pattern: /deepwiki/, brand: connectors["mcp:deepwiki"] },
  { pattern: /github/, brand: connectors["oauth:github"] },
  { pattern: /(^|[\s_-])linear(?:$|[\s_-])/, brand: connectors["mcp:linear"] },
  { pattern: /instagram/, brand: connectors["oauth:instagram"] },
  { pattern: /(^x(?:$|_)|twitter)/, brand: connectors["oauth:x"] },
  { pattern: /discord/, brand: connectors["channel:discord"] },
  { pattern: /hubspot/, brand: hubspot },
  { pattern: /canva\b|canva_/, brand: connectors["oauth:canva"] },
  { pattern: /slack/, brand: slack },
  { pattern: /aws[\s_-]knowledge/, brand: connectors["mcp:aws-knowledge"] },
  { pattern: /cloudflare/, brand: connectors["mcp:cloudflare-docs"] },
  { pattern: /microsoft[\s_-]learn/, brand: connectors["mcp:microsoft-learn"] },
  { pattern: /google[\s_-]?docs?/, brand: { icon: SiGoogledocs, hex: SiGoogledocsHex } },
  { pattern: /google[\s_-]?slides?/, brand: { icon: SiGoogleslides, hex: SiGoogleslidesHex } },
  { pattern: /google[\s_-]?chat/, brand: { icon: SiGooglechat, hex: SiGooglechatHex } },
  { pattern: /google[\s_-]?forms?/, brand: { icon: SiGoogleforms, hex: SiGoogleformsHex } },
  { pattern: /google[\s_-]?tasks?/, brand: { icon: SiGoogletasks, hex: SiGoogletasksHex } },
  { pattern: /notion/, brand: { icon: SiNotion, hex: SiNotionHex, monochrome: true } },
  { pattern: /postgres/, brand: { icon: SiPostgresql, hex: SiPostgresqlHex } },
  { pattern: /stripe/, brand: { icon: SiStripe, hex: SiStripeHex } },
];

/**
 * Resolve a recognizable service mark for a tool from its name/label,
 * so e.g. a Gmail tool node reads as Gmail at a glance. Returns null
 * when no brand matches — callers fall back to the node-type icon.
 */
export function getBrandIcon(
  ...nameParts: Array<string | undefined>
): BrandIcon | null {
  const haystack = nameParts.filter(Boolean).join(" ").toLowerCase();
  if (!haystack) return null;
  for (const { pattern, brand } of BRAND_MATCHERS) {
    if (pattern.test(haystack)) return brand;
  }
  return null;
}
