"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUp, Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SetupAppearance } from "./appearance";
import { SetupPurpose } from "./purpose";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { nextSetupStep, purposeDraft, saveSetup, setupSteps, type SetupReply, type SetupStep } from "@/lib/agent-setup";
import { setupDraft, type SetupDraft, type RoutineDraft } from "@/lib/setup-drafts";
import type { CommonAgent } from "@/types/agent";
import { SetupTools } from "./tools";
import { SetupRoutines } from "./routines";
import { SetupComputer } from "./computer";

export type SetupQuestionProps = {
  agentId: string;
  sessionId: string;
  local: boolean;
  onAnswer: (answer: string) => void;
  goal?: string;
  recommendations?: string[];
  suggestions?: RoutineDraft[];
  technical?: boolean;
  standalone?: boolean;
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
  turnData,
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
  onDraftRequest: (final: boolean) => void;
  turnData: ({ role: string; content: string; isStreaming?: boolean } | undefined)[];
  streaming: boolean;
}) {
  const [replies, setReplies] = useState(setup.replies);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<SetupStep>();
  const current = review ?? nextSetupStep(replies);
  const requestReview = useRef(false);
  const active = useRef<HTMLDivElement>(null);
  const end = nextSetupStep(replies) || review ? turns.length : replies.at(-1)?.after ?? 0;
  const purposeEnd = replies[0]?.after ?? end;
  const goal = turnData.slice(0, purposeEnd)
    .filter((item) => item?.role === "human" || item?.role === "user")
    .map((item) => item?.content).join(" ");
  const plans = new Map<number, SetupDraft>();
  let role: SetupDraft | undefined;
  let suggestions: RoutineDraft[] | undefined;
  for (let i = 0; i < end; i++) {
    const item = turnData[i];
    if (item?.role !== "ai" || typeof item.content !== "string") continue;
    const plan = setupDraft(item.content, !!item.isStreaming, purposeDraft(item));
    if (!plan) continue;
    plans.set(i, plan);
    if (i < purposeEnd && plan.profile) role = plan;
    if (plan.tasks) suggestions = plan.tasks;
  }
  const technical = /\b(coding|code|deploy\w*|devops|repos?|testing|browser automation|scripts?|terminal|software|python|github)\b/i.test(goal);
  const showRole = replies[0]?.answer !== "Not now" ? role : undefined;
  const prompts = {
    purpose: `Hi, I’m ${agent.name}. What would you like me to take off your plate?`,
    appearance: local ? "How would you like me to look?" : showRole?.appearance || "How would you like me to look and sound?",
    tools: showRole?.tools || "Which apps would you like me to use?",
    routines: showRole?.routines || (role?.tasks?.length ? "Here’s the routine you mentioned. What would you change?" : "What should I do regularly, and when?"),
    computer: local
      ? "Would you like to set up my workspace on this computer?"
      : showRole?.computer || "Would you like me to have my own computer?",
    review: "Let’s make sure I’ve got everything right.",
  };

  useEffect(() => {
    onStep(current);
    if (current === "review" && requestReview.current) {
      requestReview.current = false;
      onDraftRequest(true);
    }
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
      : [...replies, { step, answer: text, after: Math.max(turns.length, replies.at(-1)?.after ?? 0),
          ...(step === "computer" ? { review: true as const } : {}) }];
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
    if (!review && step === "computer" && (goal.trim() || next.some((reply) => reply.answer !== "Not now"))) {
      requestReview.current = true;
    }
    setReview(undefined);
  }

  let offset = 0;
  return (
    <>
      {setupSteps.map((step, index) => {
        if (index >= replies.length && step !== current) return null;
        const reply = replies[index];
        const through = reply?.after ?? turns.length;
        const from = offset;
        const chat = turns.slice(from, through);
        offset = through;
        const Question = step === "purpose" || step === "review" ? undefined : questions[step];
        const writing = !Question && step === current;
        const proposal = [...plans.keys()].reverse().find((key) => key >= from && key < through && plans.get(key)?.profile);
        for (const [key, plan] of plans) {
          if (key < from || key >= through) continue;
          chat[key - from] = (
            <div key={key} className="mb-4 max-w-xl break-words text-[15px] leading-6">
              <p>{plan.summary || "Putting your draft together…"}</p>
              {writing && key === proposal && plan.profile && (
                <fieldset className="min-w-0" disabled={saving || streaming}>
                  <SetupPurpose agent={agent} local={local} final={step === "review"} proposal={plan.profile}
                    onAgentUpdated={onAgentUpdated} onAnswer={(text) => void answer(step, text)} />
                </fieldset>
              )}
            </div>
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
                  {index + 1} of {replies[4] && !replies[4].review ? 5 : setupSteps.length}
                </span>
              </div>
              <p className="break-words text-[15px] leading-6" aria-live="polite">
                {prompts[step]}
              </p>
              {step === "purpose" && writing && !chat.length && (
                <p className="max-w-lg text-sm leading-6 text-muted-foreground">
                  Tell me what a good result looks like, which apps you use and when you need it.
                </p>
              )}
              {step === "routines" && chat}
              {current === step && Question && (
                <fieldset disabled={saving || streaming} className="min-w-0" aria-busy={saving}>
                  <Question
                    agent={agent}
                    onAgentUpdated={onAgentUpdated}
                    agentId={agent.agentId}
                    sessionId={sessionId}
                    local={local}
                    goal={goal}
                    technical={technical}
                    recommendations={showRole?.apps}
                    suggestions={suggestions}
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
            {step !== "routines" && chat}
            {writing && proposal === undefined && !streaming && (
              <div className="mb-4 flex flex-wrap gap-2">
                {(chat.length > 0 || step === "review") && (
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-full"
                    disabled={saving}
                    onClick={() => onDraftRequest(step === "review")}
                  >
                    {step === "review" ? "Review setup" : "Suggest a role"}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full px-4"
                  disabled={saving || streaming}
                  onClick={() => void answer(step, step === "review" ? "Keep my current settings." : "Not now")}
                >
                  {step === "review" ? "Keep current" : "Not now"}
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
              step !== "routines" && (!writing || (proposal !== undefined && proposal < through - 1)) && (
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
                {!current && (step === "purpose" || step === "review") && (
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
                {!current && step !== "purpose" && step !== "review" && (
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
