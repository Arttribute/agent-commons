"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { saveProfile } from "./save-profile";
import type { PurposeDraft } from "@/lib/agent-setup";
import type { CommonAgent } from "@/types/agent";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function SetupPurpose({
  agent, proposal, local, onAgentUpdated, onAnswer, final,
}: {
  agent: CommonAgent;
  proposal: PurposeDraft;
  local: boolean;
  onAgentUpdated?: (agent: CommonAgent) => void;
  onAnswer: (answer: string) => void;
  final?: boolean;
}) {
  const [draft, setDraft] = useState(proposal);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);

  async function approve() {
    const description = draft.description.trim();
    const instructions = draft.instructions.trim();
    if (!description || !instructions || saving) return;
    if (saved) return onAnswer(saved);
    setSaving(true);
    setError("");
    try {
      await saveProfile(agent.agentId, local, { description, instructions }, onAgentUpdated);
      const answer = final ? "That looks good. Let’s get started." : "That’s right. Let’s continue.";
      setSaved(answer);
      onAnswer(answer);
    } catch {
      setError("I couldn’t save that. Your draft is still here. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-purpose-draft ref={card} className="mt-3 max-w-xl space-y-3 scroll-my-4">
      {editing && (
        <div className="space-y-3 rounded-2xl border bg-card p-4">
          {(["description", "instructions"] as const).map((key) => (
            <label key={key} className="block space-y-1.5">
              <span className="text-sm font-medium">{key === "description" ? "Description" : "System prompt"}</span>
              <Textarea
                className={key === "description" ? "min-h-16" : "min-h-44"}
                maxLength={key === "description" ? 2000 : 20000}
                disabled={saving || Boolean(saved)}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            You can change these later in settings.
            <button type="button" className="shrink-0 underline" disabled={saving || Boolean(saved)}
              onClick={() => setDraft(proposal)}>Reset edits</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" className="gap-1.5 rounded-full px-4"
          disabled={saving || !draft.instructions.trim() || !draft.description.trim()} onClick={() => void approve()}>
          {saving && <Loader2 className="size-4 animate-spin" />}
          {saved ? "Continue" : "Accept and continue"}
        </Button>
        {!saved && (
          <>
            <Button type="button" size="sm" variant="outline" className="gap-1 rounded-full"
              disabled={saving} aria-expanded={editing} onClick={() => setEditing(!editing)}>
              {editing ? "Hide details" : "View and edit"}
              <ChevronDown className={editing ? "size-3.5 rotate-180" : "size-3.5"} />
            </Button>
            <Button type="button" size="sm" variant="ghost" className="rounded-full text-muted-foreground"
              disabled={saving} onClick={() => onAnswer(final ? "Keep my current settings." : "Not now")}>
              {final ? "Keep current" : "Not now"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
