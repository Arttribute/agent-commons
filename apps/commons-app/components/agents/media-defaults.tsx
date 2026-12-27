"use client";

// The voice an agent speaks with and the models it uses for pictures, video,
// speech and music. "Automatic" leaves the choice to Agent Commons.

import { useEffect, useState } from "react";
import { InfoHint } from "@/components/ui/info-hint";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";

type Option = { id: string; name: string };
type Kind = "imageModel" | "videoModel" | "audioModel" | "musicModel" | "voiceModel" | "transcriptionModel";
export type MediaDefaults = { ttsProvider: string; ttsVoice: string; mediaModels: Record<string, string> };

const AUTOMATIC = "__automatic";
const cloudFields: { key: Kind; label: string }[] = [
  { key: "imageModel", label: "Images" }, { key: "videoModel", label: "Video" },
  { key: "audioModel", label: "Speech" }, { key: "musicModel", label: "Music" },
];
const localFields: { key: Kind; label: string }[] = [
  { key: "voiceModel", label: "Voice" }, { key: "imageModel", label: "Images" }, { key: "transcriptionModel", label: "Transcription" },
];
const localOptions: Partial<Record<Kind, Option[]>> = {
  voiceModel: [
    { id: "female", name: "Female" }, { id: "male", name: "Male" },
    ...["Heart", "Bella", "Michael", "George"].map((name) => ({ id: `kokoro-${name.toLowerCase()}`, name: `Kokoro ${name}` })),
  ],
  transcriptionModel: ["Tiny", "Base", "Small"].map((name) => ({ id: `Xenova/whisper-${name.toLowerCase()}`, name: `Whisper ${name}` })),
};
const titled = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

async function voicesFrom(provider: string): Promise<Option[]> {
  const response = await fetch(`/api/tts/voices?provider=${provider}`);
  if (!response.ok) return [];
  const { data } = (await response.json()) as { data?: Option[] };
  return (data ?? []).map((voice) => ({ id: `${provider}/${voice.id}`, name: titled(voice.name) }));
}

function Choice({ id, label, value, groups, disabled, onChange }: {
  id: string; label: string; value: string; groups: { label?: string; options: Option[] }[]; disabled?: boolean; onChange: (value: string) => void;
}) {
  const known = !value || groups.some((group) => group.options.some((option) => option.id === value));
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || AUTOMATIC} disabled={disabled} onValueChange={(next) => onChange(next === AUTOMATIC ? "" : next)}>
        <SelectTrigger id={id} className="rounded-lg"><SelectValue /></SelectTrigger>
        <SelectContent className="max-h-80">
          <SelectItem value={AUTOMATIC}>Automatic</SelectItem>
          {!known && <SelectItem value={value}>{value.split(/[:/]/).pop()}</SelectItem>}
          {groups.filter((group) => group.options.length > 0).map((group) => (
            <SelectGroup key={group.label ?? "all"}>
              {group.label && <SelectLabel>{group.label}</SelectLabel>}
              {group.options.map((option) => <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>)}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function MediaDefaultsFields({ value, onChange, disabled, local }: {
  value: MediaDefaults; onChange: (value: MediaDefaults) => void; disabled?: boolean; local?: boolean;
}) {
  const [models, setModels] = useState<Partial<Record<Kind, Option[]>>>(local ? localOptions : {});
  const [voices, setVoices] = useState<{ builtIn: Option[]; elevenLabs: Option[] }>({ builtIn: [], elevenLabs: [] });

  useEffect(() => {
    let left = false;
    if (local) {
      void window.agentCommonsLocal?.listImageModels()
        .then((images) => { if (!left) setModels({ ...localOptions, imageModel: images ?? [] }); })
        .catch(() => undefined);
    } else {
      void fetch("/api/canvas/models", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => {
          const listed = (payload?.data ?? payload)?.models as { kind: string; available: boolean; modelKey: string; displayName: string }[] | undefined;
          if (left || !listed) return;
          setModels(Object.fromEntries(cloudFields.map(({ key }) => [
            key, listed.filter((model) => `${model.kind}Model` === key && model.available).map((model) => ({ id: model.modelKey, name: model.displayName })),
          ])));
        })
        .catch(() => undefined);
      void Promise.all(["openai", "elevenlabs"].map((provider) => voicesFrom(provider).catch(() => [])))
        .then(([builtIn, elevenLabs]) => { if (!left) setVoices({ builtIn, elevenLabs }); });
    }
    return () => { left = true; };
  }, [local]);

  const pickModel = (key: Kind, model: string) => onChange({ ...value, mediaModels: { ...value.mediaModels, [key]: model } });
  const pickVoice = (voice: string) => {
    const [provider, ...name] = voice.split("/");
    onChange({ ...value, ttsProvider: voice ? provider : "", ttsVoice: name.join("/") });
  };

  return (
    <section aria-labelledby="media-defaults" className="grid gap-3 border-t border-border pt-5">
      <h3 id="media-defaults" className="flex items-center gap-1.5 text-sm font-medium">
        Voice and media
        <InfoHint label="About voice and media" docs="agentVoice">The agent uses these when it speaks or makes pictures, video, speech and music. Ask for a different model in chat at any time.</InfoHint>
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {!local && (
          <Choice
            id="agent-voice"
            label="Voice"
            disabled={disabled}
            value={value.ttsVoice ? `${value.ttsProvider || "openai"}/${value.ttsVoice}` : ""}
            groups={[{ label: voices.elevenLabs.length ? "Built in" : undefined, options: voices.builtIn }, { label: "ElevenLabs", options: voices.elevenLabs }]}
            onChange={pickVoice}
          />
        )}
        {(local ? localFields : cloudFields).map(({ key, label }) => (
          <Choice key={key} id={`agent-${key}`} label={label} disabled={disabled} value={value.mediaModels[key] ?? ""} groups={[{ options: models[key] ?? [] }]} onChange={(model) => pickModel(key, model)} />
        ))}
      </div>
    </section>
  );
}
