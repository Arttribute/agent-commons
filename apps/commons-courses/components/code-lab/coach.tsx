import { useState, useRef, useEffect } from "react";
import { terminalName } from "@/lib/code-lab/wiring";
import { useSession } from "next-auth/react";
import ReactMarkdown from "react-markdown";
import { Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  levels,
  parts,
  pinName,
  type Assistance,
  type Work,
  type Project,
} from "@/lib/code-lab/project";
import {
  allowedLevel,
  levelText,
  type Answer,
  type Proposal,
} from "@/lib/code-lab/assistance";

export function Coach({
  id,
  lesson,
  work,
  output,
  ceiling,
  apply,
}: {
  id?: string;
  lesson?: string;
  work: Work;
  output: string;
  ceiling: Assistance;
  apply: (p: Proposal) => void;
}) {
  const { data: session, status } = useSession();
  const [choice, setChoice] = useState<Assistance>("hint");
  const level = allowedLevel(choice, ceiling);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [issue, setIssue] = useState("");
  const [chat, setChat] = useState<
    { role: "user" | "assistant"; content: string }[]
  >([]);
  const [pending, setPending] = useState<{
    base: Project;
    change: Proposal;
    level: Assistance;
    step: number;
  } | null>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight);
  }, [chat, busy]);
  async function ask(message: string) {
    if (busy || !message.trim()) return;
    setInput("");
    setPending(null);
    setBusy(true);
    setIssue("");
    setChat((c) => [...c, { role: "user", content: message }]);
    try {
      const response = await fetch("/api/code-lab/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          lesson,
          work,
          level,
          output: output.slice(-2000),
          message,
          history: chat
            .slice(-8)
            .map((m) => ({ ...m, content: m.content.slice(0, 3500) })),
        }),
      });
      const answer: Answer & { error?: string } = await response.json();
      if (!response.ok)
        throw new Error(answer.error || "Try again in a moment.");
      setChat((c) => [...c, { role: "assistant", content: answer.reply }]);
      if (answer.proposal)
        setPending({
          base: work.project,
          change: answer.proposal,
          level,
          step: work.step,
        });
    } catch (e) {
      setIssue(e instanceof Error ? e.message : "Could not connect.");
      setInput(message);
    } finally {
      setBusy(false);
    }
  }
  const proposal = pending?.change;
  const next = proposal?.project;
  const fresh =
    pending?.base === work.project &&
    pending.step === work.step &&
    pending.level === level;
  return (
    <div className="space-y-3 text-xs leading-5">
      <label className="block font-semibold">
        Assistance
        <select
          className="mt-1 block w-full rounded-lg border border-stone-200 p-2 font-normal"
          value={level}
          disabled={busy || ceiling === "off"}
          onChange={(e) => {
            setChoice(e.target.value as Assistance);
            setPending(null);
          }}
        >
          {levels.slice(0, levels.indexOf(ceiling) + 1).map((l) => (
            <option value={l} key={l}>
              {levelText[l]}
            </option>
          ))}
        </select>
      </label>
      {level === "off" ? (
        <p>
          {ceiling === "off"
            ? "The copilot is disabled for this lab."
            : "Choose how much help you want."}
        </p>
      ) : !session ? (
        <a
          className="block rounded-lg bg-stone-900 p-3 text-center font-medium text-white"
          href={
            "/auth/signin?callbackUrl=" +
            encodeURIComponent(id ? "/labs/" + id : "/labs?lesson=" + lesson)
          }
        >
          {status === "loading"
            ? "Connecting…"
            : "Sign in with Commons to ask for help"}
        </a>
      ) : (
        <>
          <p className="text-stone-500">
            The copilot receives your current step, code, wiring, notes and
            recent output when you ask.
          </p>
          {[
            "Guide me through this step.",
            "Help me debug my last run.",
            ...(level === "run"
              ? ["Wire this circuit and run a test."]
              : level === "build"
                ? ["Help connect these parts."]
                : []),
          ].map((m) => (
            <button
              key={m}
              disabled={busy}
              className="mb-1 block w-full rounded-lg border border-teal-200 bg-teal-50 p-2 text-left text-teal-950"
              onClick={() => void ask(m)}
            >
              {m}
            </button>
          ))}
          <div
            ref={log}
            className="max-h-72 space-y-3 overflow-auto break-words"
            aria-live="polite"
          >
            {chat.map((m, i) => (
              <div
                key={i}
                className={
                  m.role === "user"
                    ? "rounded-lg bg-stone-100 p-2"
                    : "lab-reply"
                }
              >
                <ReactMarkdown
                  allowedElements={[
                    "p",
                    "em",
                    "strong",
                    "ul",
                    "ol",
                    "li",
                    "code",
                    "pre",
                    "br",
                  ]}
                  unwrapDisallowed
                >
                  {m.content}
                </ReactMarkdown>
              </div>
            ))}
            {busy && <p>Checking your project…</p>}
          </div>
          {proposal && next && (
            <div className="space-y-2 rounded-xl border border-teal-300 bg-teal-50 p-2">
              <strong className="flex items-center gap-1">
                <Sparkles size={14} />
                Review changes
              </strong>
              {next.wires ? (
                <div className="max-h-44 space-y-1 overflow-auto">
                  {next.wires.map((w, i) => (
                    <p key={i}>
                      {terminalName(w.from, next.components)} →{" "}
                      {terminalName(w.to, next.components)}
                    </p>
                  ))}
                </div>
              ) : (
                next.components.map((p, i) => (
                  <p key={i}>
                    {parts[p.kind].name} ·{" "}
                    {p.pins
                      .map((n) =>
                        n === null ? "Open" : pinName(next.board, n),
                      )
                      .join(" / ")}
                  </p>
                ))
              )}
              {next.code !== work.project.code ? (
                <pre className="max-h-56 overflow-auto rounded bg-white p-2">
                  {next.code}
                </pre>
              ) : (
                <p>Use current code</p>
              )}
              {!fresh ? (
                <p>
                  Project or assistance changed. Ask again to update the
                  proposal.
                </p>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    apply(proposal);
                    setPending(null);
                  }}
                >
                  {" "}
                  {proposal.run ? "Apply and run" : "Apply changes"}{" "}
                </Button>
              )}
              <button className="ml-2" onClick={() => setPending(null)}>
                Dismiss
              </button>
            </div>
          )}
          {issue && <p className="text-red-700">{issue}</p>}
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
          >
            <textarea
              className="min-w-0 flex-1 rounded-lg border border-stone-300 p-2"
              aria-label="Question for copilot"
              placeholder="Ask about this project"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={3}
              maxLength={1500}
            />
            <button
              disabled={busy || !input.trim()}
              className="rounded-lg bg-stone-900 p-2 text-white disabled:opacity-40"
              aria-label="Ask copilot"
            >
              <Send size={15} />
            </button>
          </form>
        </>
      )}
    </div>
  );
}
