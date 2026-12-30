"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { saveProfile } from "./save-profile";
import type { PurposeDraft } from "@/lib/agent-setup";
import type { CommonAgent } from "@/types/agent";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Keep the proposal separate from the live agent until its owner approves it. */
export function SetupPurpose({
  agent,
  proposal,
  local,
  onAgentUpdated,
  onAnswer,
}: {
  agent: CommonAgent;
  proposal: PurposeDraft;
  local: boolean;
  onAgentUpdated?: (agent: CommonAgent) => void;
  onAnswer: (answer: string) => void;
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
      const answer = editing ? "Use my edited instructions." : "Use this draft.";
      setSaved(answer);
      onAnswer(answer);
    } catch {
      setError("I couldn’t save these instructions. Your draft is still here. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-purpose-draft ref={card} className="mb-4 max-w-xl space-y-3 scroll-my-4">
      <div className="space-y-3 rounded-2xl border bg-card p-4">
        {(["description", "instructions"] as const).map((key) => (
          <label key={key} className="block space-y-1.5">
            <span className="text-sm font-medium">{key === "description" ? "Description" : "System prompt"}</span>
            {editing ? (
              <Textarea
                className={key === "description" ? "min-h-16" : "min-h-44"}
                maxLength={key === "description" ? 2000 : 20000}
                disabled={saving || Boolean(saved)}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            ) : (
              <span className="block whitespace-pre-wrap break-words text-sm leading-6">{draft[key]}</span>
            )}
          </label>
        ))}
        <p className="text-xs leading-5 text-muted-foreground">
          Ask me for changes in chat. You can also edit this later in Profile and Instructions.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="gap-1.5 rounded-full px-4"
          disabled={saving || !draft.instructions.trim() || !draft.description.trim()}
          onClick={() => void approve()}
        >
          {saving && <Loader2 className="size-4 animate-spin" />}
          {saved ? "Continue" : editing ? "Save changes" : "Use this draft"}
        </Button>
        {!saved && (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 rounded-full"
              disabled={saving}
              onClick={() => {
                setDraft(proposal);
                setEditing(!editing);
                setError("");
              }}
            >
              {!editing && <Pencil className="size-3.5" />}
              {editing ? "Cancel" : "Edit"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="rounded-full"
              disabled={saving}
              onClick={() => onAnswer("Not now")}
            >
              Not now
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
