"use client";

// The voice an agent speaks with and the models it uses for pictures, video,
// speech and music. "Automatic" leaves the choice to Agent Commons.

import { useEffect, useId, useState } from "react";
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

async function voicesFrom(provider: string, signal: AbortSignal): Promise<Option[]> {
  const response = await fetch(`/api/tts/voices?provider=${provider}`, { signal });
  if (!response.ok) throw new Error("Could not load voices");
  const { data } = (await response.json()) as { data?: Option[] };
  return (data ?? []).map((voice) => ({ id: `${provider}/${voice.id}`, name: titled(voice.name) }));
}

function Choice({ id, label, value, groups, disabled, onChange, automatic = "Automatic", fallback }: {
  id: string; label: string; value: string; groups: { label?: string; options: Option[] }[]; disabled?: boolean; onChange: (value: string) => void;
  automatic?: string; fallback?: string;
}) {
  const known = !value || groups.some((group) => group.options.some((option) => option.id === value));
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || AUTOMATIC} disabled={disabled} onValueChange={(next) => onChange(next === AUTOMATIC ? "" : next)}>
        <SelectTrigger id={id} className="min-w-0 rounded-lg [&>span]:truncate"><SelectValue /></SelectTrigger>
        <SelectContent className="max-h-80">
          <SelectItem value={AUTOMATIC}>{automatic}</SelectItem>
          {!known && <SelectItem value={value}>{fallback ?? value.split(/[:/]/).pop()}</SelectItem>}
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

export type VoicePreference = Pick<MediaDefaults, "ttsProvider" | "ttsVoice">;

export function AgentVoicePicker({ value, onChange, disabled, copilot }: {
  value: VoicePreference; onChange: (value: VoicePreference) => void; disabled?: boolean; copilot?: boolean;
}) {
  const id = useId();
  const [voices, setVoices] = useState<{ builtIn: Option[]; elevenLabs: Option[] }>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    void Promise.allSettled(["openai", "elevenlabs"].map((provider) => voicesFrom(provider, abort.signal)))
      .then(([builtIn, elevenLabs]) => {
        if (abort.signal.aborted) return;
        setVoices({
          builtIn: builtIn.status === "fulfilled" ? builtIn.value : [],
          elevenLabs: elevenLabs.status === "fulfilled" ? elevenLabs.value : [],
        });
        setFailed(builtIn.status === "rejected" || elevenLabs.status === "rejected");
      });
    return () => abort.abort();
  }, [attempt]);

  const selected = value.ttsVoice ? `${value.ttsProvider || "openai"}/${value.ttsVoice}` : "";
  const missing = !failed && voices && selected.startsWith("elevenlabs/") && !voices.elevenLabs.some(({ id }) => id === selected);
  return (
    <div className="grid min-w-0 gap-1.5">
      <Choice id={id} label="Voice" disabled={disabled || !voices}
        automatic={copilot ? "Automatic · Meridian" : "Automatic · Marin"}
        value={selected}
        fallback={!voices ? "Loading voices…" : value.ttsProvider === "elevenlabs" ? "Saved ElevenLabs voice" : undefined}
        groups={[
          { label: "Built in", options: voices?.builtIn ?? [] },
          { label: "ElevenLabs · extra speech credits", options: voices?.elevenLabs ?? [] },
        ]}
        onChange={(choice) => {
          const [provider, voice] = choice.split("/");
          onChange({ ttsProvider: provider || "", ttsVoice: voice || "" });
        }}
      />
      {missing ? (
        <p className="text-xs text-destructive">This voice is unavailable. Choose another voice to use hands-free mode.</p>
      ) : selected.startsWith("elevenlabs/") && (
        <p className="text-xs text-muted-foreground">ElevenLabs reads replies aloud and uses extra speech credits.</p>
      )}
      {failed && <button type="button" className="w-fit text-xs underline" onClick={() => retry(attempt + 1)}>
        Some voices didn’t load. Retry
      </button>}
    </div>
  );
}

export function MediaDefaultsFields({ value, onChange, disabled, local, copilot }: {
  value: MediaDefaults; onChange: (value: MediaDefaults) => void; disabled?: boolean; local?: boolean; copilot?: boolean;
}) {
  const [models, setModels] = useState<Partial<Record<Kind, Option[]>>>(local ? localOptions : {});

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
    }
    return () => { left = true; };
  }, [local]);

  const pickModel = (key: Kind, model: string) => onChange({ ...value, mediaModels: { ...value.mediaModels, [key]: model } });

  return (
    <section aria-labelledby="media-defaults" className="grid gap-3 border-t border-border pt-5">
      <h3 id="media-defaults" className="flex items-center gap-1.5 text-sm font-medium">
        Voice and media
        <InfoHint label="About voice and media" docs="agentVoice">The agent uses these when it speaks or makes pictures, video, speech and music. Ask for a different model in chat at any time.</InfoHint>
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {!local && (
          <AgentVoicePicker value={value} copilot={copilot} disabled={disabled}
            onChange={(voice) => onChange({ ...value, ...voice })} />
        )}
        {(local ? localFields : cloudFields).map(({ key, label }) => (
          <Choice key={key} id={`agent-${key}`} label={label} disabled={disabled} value={value.mediaModels[key] ?? ""} groups={[{ options: models[key] ?? [] }]} onChange={(model) => pickModel(key, model)} />
        ))}
      </div>
    </section>
  );
}
