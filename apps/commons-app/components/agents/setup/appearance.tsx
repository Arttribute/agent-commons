"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { CharacterCanvas } from "@/components/agents/character";
import { AgentVoicePicker } from "@/components/agents/media-defaults";
import { AvatarViewPicker, LookControls, labelOf } from "@/components/agents/look-controls";
import { Button } from "@/components/ui/button";
import { faceUrl, newAgentLook, portrait, readLook, type Character } from "@/lib/agent-look";
import { stillImage, uploadPortrait } from "@/lib/agent-portrait";
import { cn } from "@/lib/utils";
import type { CommonAgent } from "@/types/agent";
import type { SetupQuestionProps } from "./agent-setup-chat";
import { saveProfile } from "./save-profile";

const sections = ["face", "character", "extras"] as const;

export function SetupAppearance({
  agent,
  local,
  onAnswer,
  onAgentUpdated,
}: SetupQuestionProps & { agent: CommonAgent; onAgentUpdated?: (agent: CommonAgent) => void }) {
  const [look, setLook] = useState<Character>(() => readLook(agent.avatar) ?? newAgentLook());
  const [photo, setPhoto] = useState(() => portrait(agent.avatar));
  const [voice, setVoice] = useState({ ttsProvider: agent.ttsProvider ?? "", ttsVoice: agent.ttsVoice ?? "" });
  const [section, setSection] = useState<(typeof sections)[number]>("face");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    editor.current?.scrollIntoView({ block: "nearest" });
  }, [section, photo]);

  async function choose(file: File) {
    setBusy(true);
    setError("");
    try {
      setPhoto(await stillImage(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "I couldn’t open that image.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (busy) return;
    if (confirmed) return onAnswer(confirmed);
    setBusy(true);
    setError("");
    try {
      const image = photo && photo !== agent.avatar && !local ? await uploadPortrait(photo) : photo;
      const avatar = image ?? faceUrl(look);
      const changedVoice = !local && (voice.ttsVoice !== (agent.ttsVoice ?? "") || voice.ttsProvider !== (agent.ttsProvider ?? ""));
      if (agent.avatar !== avatar || changedVoice) {
        await saveProfile(agent.agentId, local, {
          avatar,
          ...(changedVoice ? { ttsProvider: voice.ttsProvider || null, ttsVoice: voice.ttsVoice || null } : {}),
        }, onAgentUpdated);
      }
      const answer = changedVoice ? "Use this look and voice." : photo ? "Use my image." : "Use this look.";
      setConfirmed(answer);
      onAnswer(answer);
    } catch {
      setError("Couldn’t save these preferences. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={editor} className="max-w-md space-y-3 scroll-my-4">
      <fieldset
        disabled={busy || Boolean(confirmed)}
        className="min-w-0 space-y-3"
      >
        <div className="flex items-center gap-4">
          <div className="flex h-24 w-28 shrink-0 items-center justify-center">
            {photo ? (
              <AgentAvatar src={photo} name={agent.name} size={80} />
            ) : (
              <CharacterCanvas look={look} interactive />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium">{agent.name}</p>
            <p className="mt-1 text-xs leading-4 text-muted-foreground">
              {photo ? "Static image everywhere" : "Animated in chat and hands-free mode"}
            </p>
            <input
              ref={input}
              type="file"
              className="hidden"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void choose(file);
              }}
            />
            <button
              type="button"
              className="mt-1 inline-flex min-h-8 items-center gap-1.5 text-xs font-medium hover:underline"
              onClick={() => input.current?.click()}
            >
              <ImagePlus className="size-3.5" />
              {photo ? "Change image" : "Upload image"}
            </button>
          </div>
        </div>
        {!local && <AgentVoicePicker value={voice} onChange={setVoice}
          copilot={agent.isSystemManaged && agent.isDefault} disabled={busy || Boolean(confirmed)} />}
        {photo ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => {
              setPhoto(undefined);
              setError("");
            }}
          >
            Use an animated avatar
          </Button>
        ) : (
          <>
            <AvatarViewPicker look={look} onChange={setLook} />
            <div role="group" aria-label="Appearance options" className="flex gap-1 rounded-full bg-muted p-1">
              {sections.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={key === section}
                  className={cn(
                    "min-h-8 flex-1 rounded-full px-2 text-xs font-medium",
                    section === key
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  onClick={() => setSection(key)}
                >
                  {key === "face" ? "Features" : labelOf(key)}
                </button>
              ))}
            </div>
            <LookControls section={section} look={look} onChange={setLook} />
          </>
        )}
      </fieldset>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="gap-2 rounded-full px-4"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {confirmed ? "Continue" : local ? "Save look" : "Save preferences"}
        </Button>
        {!confirmed && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full px-4"
            disabled={busy}
            onClick={() => onAnswer("Not now")}
          >
            Not now
          </Button>
        )}
      </div>
    </div>
  );
}
