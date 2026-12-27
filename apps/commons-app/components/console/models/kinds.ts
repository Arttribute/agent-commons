import { AudioLines, Clapperboard, Image, ListChecks, MessageSquareText, Mic, Music, Volume2, type LucideIcon } from "lucide-react";
import type { CatalogModel, ModelKind } from "@/lib/catalog";
import { rate } from "@/components/developers/kit";

/** Every kind of model, in the order the catalog shows them. */
export const kinds: { id: ModelKind; label: string; title: string; text: string; icon: LucideIcon; play: string }[] = [
  { id: "text", label: "Language", title: "Language models", text: "Write, reason, read images and call your tools.", icon: MessageSquareText, play: "chat" },
  { id: "image", label: "Image", title: "Image models", text: "Make pictures from words, or edit the ones you have.", icon: Image, play: "images" },
  { id: "video", label: "Video", title: "Video models", text: "Turn a prompt or a picture into a clip.", icon: Clapperboard, play: "video" },
  { id: "speech", label: "Speech", title: "Speech models", text: "Read text aloud in a natural voice.", icon: Volume2, play: "speech" },
  { id: "transcription", label: "Transcription", title: "Transcription models", text: "Turn recordings into text.", icon: Mic, play: "speech" },
  { id: "live", label: "Live voice", title: "Live voice models", text: "Talk with people in real time.", icon: AudioLines, play: "live" },
  { id: "music", label: "Music", title: "Music models", text: "Compose a clip or a full song.", icon: Music, play: "speech" },
  { id: "decisions", label: "Checks", title: "Checks", text: "Answer yes or no questions about a text, for moderation and routing.", icon: ListChecks, play: "checks" },
];
export const kindOf = (id: string) => kinds.find((kind) => kind.id === id) ?? kinds[0];

export const playHref = (model: CatalogModel) => {
  const mode = model.kind === "transcription" ? "&mode=transcribe" : model.kind === "music" ? "&mode=music" : "";
  return `/developers/play/${kindOf(model.kind).play}?model=${encodeURIComponent(model.id)}${mode}`;
};

export const tiers: Record<CatalogModel["tier"], string> = {
  frontier: "Most capable", standard: "Balanced", fast: "Fast", free: "Free", local: "Local",
};
export const accessNote: Partial<Record<CatalogModel["access"], { label: string; text: string }>> = {
  own_key: { label: "Your own key", text: "This model runs on your own provider key. Add the key to an agent, then run that agent." },
  self_hosted: { label: "Your computer", text: "This model runs on your own computer with Ollama. Agents reach it through a connection you set up." },
};

export function tokens(count: number) {
  return count >= 1_000_000 ? `${Number((count / 1_000_000).toFixed(1))}M` : `${Math.round(count / 1_000)}K`;
}

/** One line of prices for a card. The full list is on the model's own page. */
export function priceLine(model: CatalogModel) {
  if (model.tier === "free") return "Free, with daily limits";
  const find = (label: string) => model.prices.find((price) => price.label === label);
  const input = find("Input"), output = find("Output");
  if (input && output) return `${rate(input.usd)} in, ${rate(output.usd)} out`;
  const [lowest, next] = [...model.prices].filter((price) => price.label !== "Each reference image").sort((a, b) => a.usd - b.usd);
  const shown = find("Standard") ?? lowest;
  if (!shown) return model.access === "self_hosted" ? "Runs on your computer" : "";
  return `${next && shown === lowest ? "From " : ""}${rate(shown.usd)} ${unitText(shown.unit)}`;
}
export const unitText = (unit: string) => `per ${unit}`;
