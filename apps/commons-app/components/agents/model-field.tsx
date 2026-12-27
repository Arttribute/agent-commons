"use client";

// Chooses the model an agent runs on. The catalogue comes first; any other
// provider's model can still be typed by name.

import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Keyboard } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MakerIcon } from "@/components/console/models/maker";
import { rate } from "@/components/developers/kit";
import type { ModelCatalogEntry, ModelChoice } from "@/hooks/use-model-catalog";

const providerNames: Record<string, string> = {
  openai: "OpenAI", anthropic: "Anthropic", google: "Google", mistral: "Mistral", groq: "Groq",
  openrouter: "OpenRouter", xai: "xAI", byteplus: "BytePlus ModelArk", ollama: "Ollama", custom: "Custom endpoint",
};
export const providerName = (id: string) => providerNames[id] ?? id;

/** Providers whose models are typed by name, because the catalogue does not list them all. */
const typed = ["openai", "anthropic", "google", "mistral", "groq", "openrouter", "xai", "custom", "ollama"];

/** The catalogue entry a choice runs on, following names that have been replaced. */
export const modelFor = (models: ModelCatalogEntry[], choice: ModelChoice) => choice.modelId
  ? models.find((model) => model.provider === choice.provider && (model.modelId === choice.modelId || model.replaces?.includes(choice.modelId)))
  : models.find((model) => model.default && model.provider === choice.provider);

/** Whether a choice only runs with the person's own provider key. */
export const needsOwnKey = (models: ModelCatalogEntry[], choice: ModelChoice) => {
  const model = modelFor(models, choice);
  return model ? model.access === "own_key" : models.length > 0 && Boolean(choice.modelId) && choice.provider !== "ollama";
};

function detail(model: ModelCatalogEntry) {
  if (model.access === "own_key") return "Runs on your own key";
  if (model.access === "self_hosted") return "Runs on your computer";
  if (model.tier === "free") return "Free, with daily limits";
  if (!model.inputPricePer1kTokens || !model.outputPricePer1kTokens) return "";
  return `${rate(model.inputPricePer1kTokens * 1000)} in, ${rate(model.outputPricePer1kTokens * 1000)} out per 1M tokens`;
}

export function ModelField({ models, value, onChange, disabled, onlyListed, managed }: {
  models: ModelCatalogEntry[];
  value: ModelChoice;
  onChange: (choice: ModelChoice) => void;
  disabled?: boolean;
  /** Hide the option to type another model. */
  onlyListed?: boolean;
  /** Managed runtimes call hosted providers only. */
  managed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const listed = useMemo(
    () => models.filter((model) => !managed || (model.provider !== "ollama" && model.provider !== "byteplus")),
    [models, managed],
  );
  const chosen = modelFor(listed, value);
  // A saved model that is not in the catalogue opens as typed, so it stays editable.
  const typing = asked || (listed.length > 0 && Boolean(value.modelId) && !chosen);
  const moved = chosen && value.modelId && chosen.modelId !== value.modelId;
  const providers = [...new Set(listed.map((model) => model.provider))];
  const ready = providers.filter((provider) => listed.some((model) => model.provider === provider && (model.access ?? "ready") === "ready"));
  const groups = [...ready, ...providers.filter((provider) => !ready.includes(provider))];
  const note = moved ? `${value.modelId} has been replaced by its provider. This agent now runs on ${chosen.displayName}.` : null;

  return (
    <div className="grid min-w-0 gap-3">
      <div className="grid min-w-0 gap-1.5">
        <Label id="agent-model-label">Model</Label>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-labelledby="agent-model-label agent-model-value"
              className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-lg border border-input bg-background px-3 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
            >
              {typing ? <Keyboard className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} /> : chosen && <MakerIcon maker={chosen.owned_by ?? chosen.provider} size={18} />}
              <span id="agent-model-value" className="min-w-0 flex-1">
                <span className="block truncate">{typing ? "Another model" : chosen?.displayName ?? (value.modelId || "Default model")}</span>
                {!typing && chosen && detail(chosen) && <span className="block truncate text-xs text-muted-foreground">{detail(chosen)}</span>}
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-72 max-w-[calc(100vw-2rem)] rounded-xl p-0 shadow-floating">
            <Command className="rounded-xl" filter={(text, search) => (text.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
              <CommandInput placeholder="Find a model" />
              <CommandList className="max-h-[min(22rem,50dvh)] overscroll-contain">
                <CommandEmpty>No model matches that.</CommandEmpty>
                {groups.map((provider) => (
                  <CommandGroup key={provider} heading={providerName(provider)}>
                    {listed.filter((model) => model.provider === provider).map((model) => (
                      <CommandItem
                        key={model.modelId}
                        value={`${model.displayName ?? ""} ${model.modelId} ${providerName(provider)}`}
                        className="gap-2.5 rounded-md"
                        onSelect={() => { setAsked(false); onChange({ provider: model.provider, modelId: model.modelId }); setOpen(false); }}
                      >
                        <MakerIcon maker={model.owned_by ?? provider} size={16} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{model.displayName ?? model.modelId}</span>
                          {detail(model) && <span className="block truncate text-xs text-muted-foreground">{detail(model)}</span>}
                        </span>
                        {!typing && model === chosen && <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
                {!onlyListed && <>
                  <CommandSeparator alwaysRender />
                  <CommandGroup forceMount>
                    <CommandItem forceMount value="another model by name" className="gap-2.5 rounded-md" onSelect={() => { setAsked(true); setOpen(false); }}>
                      <Keyboard className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">Another model</span>
                        <span className="block truncate text-xs text-muted-foreground">Type its name and use your own key</span>
                      </span>
                    </CommandItem>
                  </CommandGroup>
                </>}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {note && !typing && <p className="text-xs leading-5 text-muted-foreground">{note}</p>}
      </div>
      {typing && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="agent-model-provider">Provider</Label>
            <Select value={value.provider} disabled={disabled} onValueChange={(provider) => { setAsked(true); onChange({ provider, modelId: value.modelId }); }}>
              <SelectTrigger id="agent-model-provider" className="rounded-lg"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[...new Set([...typed, value.provider])].filter((id) => !managed || (id !== "custom" && id !== "ollama") || id === value.provider).map((id) => (
                  <SelectItem key={id} value={id}>{providerName(id)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="agent-model-id">Model ID</Label>
            <Input
              id="agent-model-id"
              className="rounded-lg font-mono text-[13px]"
              value={value.modelId}
              disabled={disabled}
              spellCheck={false}
              autoComplete="off"
              placeholder="The name the provider uses"
              onChange={(event) => { setAsked(true); onChange({ provider: value.provider, modelId: event.target.value }); }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
