import { z } from "zod";

// Deliberate subset of the Commons model registry. Every option must accept
// image and text messages. A browser never supplies a provider URL or key.
export const labModels = {
  default: { label: "Commons default", provider: "", modelId: "" },
  mini: { label: "GPT-5.4 Mini", provider: "openai", modelId: "gpt-5.4-mini" },
  sol: { label: "GPT-6.2 Sol", provider: "openai", modelId: "gpt-6.2-sol" },
  gpt: { label: "GPT-5.5", provider: "openai", modelId: "gpt-5.5" },
  flash: {
    label: "Gemini 3.6 Flash",
    provider: "google",
    modelId: "gemini-3.6-flash",
  },
  lite: {
    label: "Gemini 3.5 Flash-Lite",
    provider: "google",
    modelId: "gemini-3.5-flash-lite",
  },
  haiku: {
    label: "Claude Haiku 4.5",
    provider: "anthropic",
    modelId: "claude-haiku-4-5-20251001",
  },
  sonnet: {
    label: "Claude Sonnet 4.6",
    provider: "anthropic",
    modelId: "claude-sonnet-4-6",
  },
  opus: {
    label: "Claude Opus 4.6",
    provider: "anthropic",
    modelId: "claude-opus-4-6",
  },
} as const;
export type CopilotModel = keyof typeof labModels;
export const modelKeys = Object.keys(labModels) as [
  CopilotModel,
  ...CopilotModel[],
];
export const modelKeySchema = z.enum(modelKeys);
export const modelChoices = z
  .array(modelKeySchema)
  .min(1)
  .max(modelKeys.length)
  .refine((a) => new Set(a).size === a.length);
export function modelOverride(
  key: CopilotModel | undefined,
  allowed: CopilotModel[] = modelKeys,
) {
  const selected = key ?? allowed[0];
  if (!allowed.includes(selected)) return false;
  if (selected === "default") return undefined;
  const { provider, modelId } = labModels[selected];
  return { provider, modelId };
}
