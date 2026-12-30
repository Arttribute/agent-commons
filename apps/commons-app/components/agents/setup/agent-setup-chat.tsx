"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUp, Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SetupAppearance } from "./appearance";
import { SetupPurpose } from "./purpose";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { saveSetup, setupSteps, type PurposeDraft, type SetupReply, type SetupStep } from "@/lib/agent-setup";
import type { CommonAgent } from "@/types/agent";
import { SetupTools } from "./tools";
import { SetupRoutines } from "./routines";
import { SetupComputer } from "./computer";

export type SetupQuestionProps = {
  agentId: string;
  sessionId: string;
  local: boolean;
  onAnswer: (answer: string) => void;
};

const questions = {
  appearance: SetupAppearance,
  tools: SetupTools,
  routines: SetupRoutines,
  computer: SetupComputer,
};

/** The controls are part of an agent turn. Preserve real chat turns between
 * questions, without sending UI interactions to the model as user messages. */
export function AgentSetupChat({
  agent,
  sessionId,
  local,
  setup,
  onStep,
  turns,
  onComputerChange,
  onToolsChange,
  onAgentUpdated,
  onDraftRequest,
  proposal,
  streaming,
}: {
  agent: CommonAgent;
  sessionId: string;
  local: boolean;
  setup: { key: string; replies: SetupReply[]; synced: boolean };
  onStep: (step: SetupStep | undefined) => void;
  turns: ReactNode[];
  onComputerChange: () => void;
  onToolsChange?: () => void;
  onAgentUpdated?: (agent: CommonAgent) => void;
  onDraftRequest: () => void;
  proposal?: { index: number; draft: PurposeDraft };
  streaming: boolean;
}) {
  const [replies, setReplies] = useState(setup.replies);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<SetupStep>();
  const current = review ?? setupSteps[replies.length];
  const active = useRef<HTMLDivElement>(null);
  const prompts = {
    purpose: `Hi, I’m ${agent.name}. What would you like me to help you with?`,
    appearance: local ? "How would you like me to look?" : "How would you like me to look and sound?",
    tools: "Which apps would you like me to use?",
    routines: "What would you like me to do for you on a schedule?",
    computer: local
      ? "Would you like to set up my workspace on this computer?"
      : "Would you like me to have my own computer?",
  };

  useEffect(() => {
    onStep(current);
    if (!current && turns.length > (replies.at(-1)?.after ?? 0)) return;
    active.current?.scrollIntoView({ block: "nearest" });
    // Scroll on a change of question only. Normal messages use the chat's scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  async function answer(step: SetupStep, text: string) {
    if (saving) return;
    setError("");
    const next = review
      ? replies.map((reply) => (reply.step === step ? { ...reply, answer: text } : reply))
      : [...replies, { step, answer: text, after: Math.max(turns.length, replies.at(-1)?.after ?? 0) }];
    if (setup.synced) {
      setSaving(true);
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ setupReply: next.find((item) => item.step === step) }),
        });
        if (response.status === 409)
          throw new Error("Setup changed in another tab. Refresh this chat to continue.");
        const saved = (await response.json().catch(() => null))?.data?.replies;
        if (!response.ok || !Array.isArray(saved)) throw new Error("Couldn’t save your answer. Please try again.");
        setReplies(saved);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Couldn’t save your answer.");
        return;
      } finally {
        setSaving(false);
      }
    } else {
      saveSetup(setup.key, next);
      setReplies(next);
    }
    setReview(undefined);
  }

  let offset = 0;
  return (
    <>
      {setupSteps.map((step, index) => {
        if (index > replies.length) return null;
        const reply = replies[index];
        const through = reply?.after ?? turns.length;
        const chat = turns.slice(offset, through);
        offset = through;
        const Question = step === "purpose" ? undefined : questions[step];
        const writing = current === "purpose" && step === current;
        if (writing && proposal && proposal.index < chat.length) {
          chat[proposal.index] = (
            <fieldset className="min-w-0" key={proposal.index} disabled={saving || streaming}>
              <SetupPurpose
                agent={agent}
                local={local}
                proposal={proposal.draft}
                onAgentUpdated={onAgentUpdated}
                onAnswer={(text) => void answer("purpose", text)}
              />
            </fieldset>
          );
        }
        return (
          <Fragment key={step}>
            <div
              ref={current === step ? active : undefined}
              data-setup-turn={step}
              className="mb-4 min-w-0 scroll-my-4 space-y-2.5 pt-1"
            >
              <div className="flex items-center gap-2">
                <AgentAvatar agentId={agent.agentId} name={agent.name} src={agent.avatar} size={28} />
                <span className="truncate text-sm font-medium">{agent.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {index + 1} of {setupSteps.length}
                </span>
              </div>
              <p className="break-words text-[15px] leading-6" aria-live="polite">
                {prompts[step]}
              </p>
              {writing && !chat.length && (
                <p className="max-w-lg text-sm leading-6 text-muted-foreground">
                  Tell me about a task, who it’s for and how you like things done. I’ll draft a description and
                  instructions for you to review.
                </p>
              )}
              {current === step && Question && (
                <fieldset disabled={saving || streaming} className="min-w-0" aria-busy={saving}>
                  <Question
                    agent={agent}
                    onAgentUpdated={onAgentUpdated}
                    agentId={agent.agentId}
                    sessionId={sessionId}
                    local={local}
                    onToolsChange={onToolsChange}
                    onComputerChange={onComputerChange}
                    onAnswer={(text) => void answer(step, text)}
                  />
                  {error && (
                    <p role="alert" className="mt-2 text-sm text-destructive">
                      {error}
                    </p>
                  )}
                </fieldset>
              )}
            </div>
            {chat}
            {writing && !proposal && (
              <div className="mb-4 flex flex-wrap gap-2">
                {chat.length > 0 && !streaming && (
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-full"
                    disabled={saving}
                    onClick={onDraftRequest}
                  >
                    Draft instructions
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full px-4"
                  disabled={saving || streaming}
                  onClick={() => void answer("purpose", "Not now")}
                >
                  Not now
                </Button>
              </div>
            )}
            {writing && error && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {error}
              </p>
            )}
            {current === step &&
              chat.length > 0 &&
              (!writing || (proposal && proposal.index < chat.length - 1)) && (
                <button
                  type="button"
                  className="mb-2 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs hover:bg-muted"
                  onClick={() => {
                    const turn = active.current;
                    const target = writing ? turn?.parentElement?.querySelector("[data-purpose-draft]") : turn;
                    target?.scrollIntoView({ block: "start" });
                  }}
                >
                  <ArrowUp className="size-3.5" />
                  Back to {writing ? "draft" : step === "tools" ? "apps" : step}
                </button>
              )}
            {reply && review !== step && (
              <div className="mb-5 flex items-center justify-end gap-2">
                {!current && step === "purpose" && (
                  <Link
                    className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Edit instructions"
                    href={`/studio/agents/${encodeURIComponent(agent.agentId)}?session=${encodeURIComponent(
                      sessionId
                    )}&section=instructions`}
                  >
                    <Pencil className="size-3.5" />
                  </Link>
                )}
                {!current && step !== "purpose" && (
                  <button
                    type="button"
                    aria-label={`Review ${step}`}
                    onClick={() => setReview(step)}
                    className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                )}
                <p className="max-w-[80%] break-words rounded-2xl rounded-tr-sm bg-indigo-100 px-4 py-2.5 text-sm leading-relaxed text-gray-900 dark:bg-indigo-950/40">
                  {reply.answer}
                </p>
              </div>
            )}
          </Fragment>
        );
      })}
      {!current && (
        <div ref={active} role="status" className="mb-5 flex items-start gap-2">
          <AgentAvatar agentId={agent.agentId} name={agent.name} src={agent.avatar} size={28} />
          <div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Check className="size-3.5" />
              Setup complete
            </p>
            <p className="mt-1 text-[15px]">I’m ready. What should we work on first?</p>
          </div>
        </div>
      )}
      {turns.slice(offset)}
    </>
  );
}
