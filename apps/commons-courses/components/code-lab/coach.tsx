import { useState, useRef, useEffect } from "react";
import { useSession } from "next-auth/react";
import ReactMarkdown from "react-markdown";
import { ResizablePanel } from "@agent-commons/ui";
import {
  ArrowRight,
  Check,
  Clock3,
  LoaderCircle,
  MessageSquarePlus,
  MessagesSquare,
  Minus,
  Settings2,
  X,
} from "lucide-react";
import { CopilotAvatar, IconButton } from "@/components/copilot/copilot-chrome";
import {
  boards,
  levels,
  type Assistance,
  type Work,
  type Project,
  type Room,
  toolLabels,
  type LabTool,
} from "@/lib/code-lab/project";
import {
  allowedLevel,
  levelText,
  type Answer,
  type Proposal,
} from "@/lib/code-lab/assistance";
import { template, suggestedKit } from "@/lib/code-lab/model";
import { commandLabel, type Recipient } from "@/lib/code-lab/commands";
import { CoachComposer } from "./coach-composer";
import { CoachReview } from "./coach-review";

export type Dock = "closed" | "compact" | "panel" | "history" | "settings";
type CoachProps = {
  id?: string;
  lesson?: string;
  title: string;
  sketching: boolean;
  design: boolean;
  work: Work;
  output: string;
  ceiling: Assistance;
  paused: boolean;
  room?: Room;
  review?: Recipient;
  apply: (p: Proposal, level: Assistance) => Promise<void>;
  dock: Dock;
  setDock: (dock: Dock) => void;
  target: string;
  focusOn: (target: string) => void;
};
type Message = {
  role: "user" | "assistant";
  content: string;
  decision?: string;
};
type Review = {
  base: Project;
  change: Proposal;
  level: Assistance;
  step: number;
  revision?: number;
  note: string;
};
const descriptions = {
  off: "Pause help until you turn it back on.",
  hint: "Ask questions and get hints as you work.",
  build: "Review suggested edits before applying them.",
  run: "Review edits and approve a test run in the lab.",
};

export function Coach(props: CoachProps) {
  const { data: session, status } = useSession();
  return (
    <LabChat key={session?.user.id ?? "guest"} {...props} status={status} />
  );
}

function LabChat({
  id,
  lesson,
  title,
  sketching,
  design,
  work,
  output,
  ceiling,
  paused,
  room,
  review,
  apply,
  dock,
  setDock,
  target,
  focusOn,
  status,
}: CoachProps & { status: "authenticated" | "unauthenticated" | "loading" }) {
  const signedIn = status === "authenticated";
  const expanded = dock !== "closed" && dock !== "compact";
  const view = signedIn ? dock : "panel";
  const [choice, setChoice] = useState<Assistance>("hint");
  const level = allowedLevel(choice, ceiling);
  const [applying, setApplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [issue, setIssue] = useState("");
  const [chat, setChat] = useState<Message[]>([]);
  const [recent, setRecent] = useState<Message[][]>([]);
  const [pending, setPending] = useState<Review | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const board = boards[work.project.board];
  const hardware = board.pins.length > 0;
  const notebook = work.project.board === "notebook";
  const fresh =
    pending?.base === work.project &&
    pending.step === work.step &&
    pending.level === level &&
    pending.note === work.note &&
    pending.revision === room?.revision &&
    !paused;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight);
  }, [chat, busy, expanded, view]);

  function choose(next: Assistance) {
    if (next !== level) setPending(null);
    setChoice(next);
    if (expanded) setDock("panel");
  }
  function openThread(thread: Message[] = []) {
    if (applying) return;
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setPending(null);
    setIssue("");
    setInput("");
    focusOn("");
    setRecent(
      [
        ...(chat.length ? [chat] : []),
        ...recent.filter((c) => c !== thread),
      ].slice(0, 10),
    );
    setChat(thread);
    if (expanded) setDock("panel");
  }
  async function finishReview(approved: boolean) {
    if (!pending || (approved && !fresh)) return;
    if (applying) return;
    if (approved) {
      setApplying(true);
      setIssue("");
      try {
        await apply(pending.change, level);
      } catch (e) {
        setIssue(
          e instanceof Error ? e.message : "Could not apply this action.",
        );
        return;
      } finally {
        setApplying(false);
      }
    }
    const decision = !approved
      ? "Suggestion dismissed"
      : pending.change.command
        ? commandLabel(pending.change.command, pending.change.recipient) +
          " · Done"
        : pending.change.run
          ? "Applied and requested a test run"
          : "Changes applied";
    setChat(
      chat.map((m, i) => (i === chat.length - 1 ? { ...m, decision } : m)),
    );
    setPending(null);
  }
  async function ask(question: string) {
    if (
      applying ||
      request.current ||
      !question.trim() ||
      paused ||
      level === "off"
    )
      return;
    const message = (target ? "[" + target + "]\n" : "") + question.trim();
    const controller = new AbortController();
    request.current = controller;
    setDock("panel");
    setInput("");
    focusOn("");
    setPending(null);
    setBusy(true);
    setIssue("");
    const sent: Message[] = [...chat, { role: "user", content: message }];
    setChat(sent);
    try {
      const response = await fetch("/api/code-lab/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          id,
          lesson,
          review,
          sketching,
          work:
            design && !work.project.model
              ? {
                  ...work,
                  project: {
                    ...work.project,
                    model: template(suggestedKit(work.project.components)),
                  },
                }
              : work,
          level,
          output: output.slice(-2000),
          message,
          history: chat.slice(-8).map(({ role, content, decision }) => ({
            role,
            content: decision
              ? content.slice(0, 3400) + "\n[" + decision + "]"
              : content.slice(0, 3500),
          })),
        }),
      });
      const answer: Answer & { error?: string } = await response.json();
      if (!response.ok)
        throw new Error(answer.error || "Try again in a moment.");
      if (request.current !== controller || controller.signal.aborted) return;
      setChat([...sent, { role: "assistant", content: answer.reply }]);
      if (answer.proposal)
        setPending({
          base: work.project,
          change: answer.proposal,
          level,
          step: work.step,
          revision: room?.revision,
          note: work.note,
        });
    } catch (e) {
      if (request.current !== controller) return;
      if (!controller.signal.aborted)
        setIssue(e instanceof Error ? e.message : "Could not connect.");
      setChat(chat);
      setInput((draft) => draft || message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  if (dock === "closed" || (!expanded && !signedIn)) return null;
  const prompts = review
    ? [
        "Help me review this submission.",
        ...(level === "build" || level === "run"
          ? ["Draft feedback for this learner."]
          : []),
      ]
    : room?.manages
      ? [
          "Help me teach this step.",
          "Suggest a checkpoint for my class.",
          ...(level === "build" || level === "run"
            ? ["Use this project as the class starter."]
            : []),
        ]
      : sketching
        ? [
            "Help me plan this diagram.",
            "What connection is missing?",
            ...(level === "build" || level === "run"
              ? ["Propose the next shape and arrow."]
              : []),
          ]
        : design
          ? [
              "Guide me through this step.",
              "Help me check the dimensions.",
              ...(level === "build" || level === "run"
                ? ["Suggest a small change to this model."]
                : []),
            ]
          : [
              "Guide me through this step.",
              ...(output
                ? ["Help me debug my last run."]
                : hardware
                  ? ["Trace the connections in this circuit."]
                  : notebook
                    ? ["Explain the training data."]
                    : ["Walk me through the code."]),
              ...(level === "run"
                ? [
                    hardware
                      ? "Wire this circuit and run a test."
                      : notebook
                        ? "Run the notebook and help me compare results."
                        : "Run a small test of my code.",
                  ]
                : level === "build"
                  ? [
                      hardware
                        ? "Help connect these parts."
                        : notebook
                          ? "Help me add a training cell."
                          : "Help me write a test.",
                    ]
                  : []),
            ];
  const signIn =
    "/auth/signin?callbackUrl=" +
    encodeURIComponent(id ? "/labs/" + id : "/labs?lesson=" + lesson);
  return (
    <ResizablePanel
      label="Copilot"
      side="right"
      defaultWidth={390}
      minWidth={336}
      maxWidth={560}
      className={
        "lab-coach " + (expanded ? "lab-coach-panel" : "lab-coach-compact")
      }
    >
      {expanded ? (
        <header className="flex shrink-0 items-center gap-1 border-b border-stone-200 px-3 py-3">
          <CopilotAvatar />
          <div className="ml-1.5 min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold tracking-tight text-slate-950">
              {room?.manages ? "Educator copilot" : "Copilot"}
            </h2>
            <p className="truncate text-xs text-stone-500" title={title}>
              {title}
            </p>
          </div>
          <div className="flex">
            {signedIn && (
              <>
                <IconButton
                  label="Recent chats"
                  active={view === "history"}
                  onClick={() =>
                    setDock(view === "history" ? "panel" : "history")
                  }
                >
                  <Clock3 size={16} />
                </IconButton>
                <IconButton
                  label="Copilot settings"
                  active={view === "settings"}
                  onClick={() =>
                    setDock(view === "settings" ? "panel" : "settings")
                  }
                >
                  <Settings2 size={16} />
                </IconButton>
                <IconButton label="New chat" onClick={() => openThread()}>
                  <MessageSquarePlus size={16} />
                </IconButton>
                <span className="lab-coach-minimize">
                  <IconButton
                    label="Minimize chat"
                    onClick={() => setDock("compact")}
                  >
                    <Minus size={16} />
                  </IconButton>
                </span>
              </>
            )}
            <IconButton label="Close Copilot" onClick={() => setDock("closed")}>
              <X size={16} />
            </IconButton>
          </div>
        </header>
      ) : (
        <header className="flex items-center justify-between px-3 pt-2">
          <button
            type="button"
            aria-label="Show chat"
            onClick={() => setDock("panel")}
            className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-slate-900"
          >
            <CopilotAvatar size="message" />
            Copilot
            <span className="truncate text-stone-500">
              {busy
                ? "Thinking…"
                : pending
                  ? "Review changes"
                  : "Step " + (work.step + 1)}
            </span>
            <MessagesSquare className="ml-auto mr-2 text-stone-500" size={15} />
          </button>
          <IconButton label="Close Copilot" onClick={() => setDock("closed")}>
            <Minus size={16} />
          </IconButton>
        </header>
      )}

      {expanded &&
        (view === "settings" ? (
          <section className="min-h-0 space-y-2 overflow-auto p-4">
            <h3 className="mb-3 text-sm font-semibold">
              How much help would you like?
            </h3>
            {levels.slice(0, levels.indexOf(ceiling) + 1).map((l) => (
              <button
                key={l}
                disabled={busy}
                aria-pressed={level === l}
                onClick={() => choose(l)}
                className={
                  "flex w-full items-center gap-2 rounded-xl border p-3 text-left " +
                  (l === level
                    ? "border-stone-400 bg-stone-50"
                    : "border-stone-200 hover:bg-stone-50")
                }
              >
                <span className="flex-1">
                  <span className="block text-sm font-medium">
                    {levelText[l]}
                  </span>
                  <span className="block text-xs leading-5 text-stone-500">
                    {descriptions[l]}
                  </span>
                </span>
                {l === level && <Check size={16} />}
              </button>
            ))}
            {id && !room?.manages && (
              <p className="pt-2 text-xs text-stone-600">
                Your educator allows up to <strong>{levelText[ceiling]}</strong>
                .
              </p>
            )}
            {room && !room.manages && (
              <ul className="space-y-1 text-xs text-stone-600">
                {Object.entries(toolLabels).map(([k, l]) => (
                  <li className="flex justify-between gap-2" key={k}>
                    {l}
                    <span>
                      {room.settings.tools?.[k as LabTool] === false
                        ? "Off"
                        : "On"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs leading-5 text-stone-500">
              Messages include this step, your{" "}
              {work.project.model || design ? "3D model, " : ""}
              {work.project.board !== "model" && work.project.board !== "sketch"
                ? "code, "
                : ""}
              {hardware ? "wiring, " : ""}notes and recent output.
            </p>
            <button
              className="pt-2 text-xs font-medium underline"
              onClick={() => setDock("panel")}
            >
              Back to chat
            </button>
          </section>
        ) : view === "history" ? (
          <section className="min-h-0 overflow-auto p-4">
            <h3 className="font-semibold">Recent chats</h3>
            <p className="mt-1 mb-4 text-xs text-stone-500">
              Chats stay here until you leave or reload this lab.
            </p>
            {chat.length > 0 && (
              <button
                className="mb-1 flex w-full gap-2 rounded-lg bg-stone-100 p-2 text-left"
                onClick={() => setDock("panel")}
              >
                <span className="flex-1 truncate">{chat[0].content}</span>
                <span className="text-xs text-stone-500">Current</span>
              </button>
            )}
            {recent.map((thread, i) => (
              <button
                key={i}
                className="block w-full truncate rounded-lg p-2 text-left hover:bg-stone-100"
                onClick={() => openThread(thread)}
              >
                {thread[0].content}
              </button>
            ))}
            {!recent.length && !chat.length && (
              <p className="my-8 text-center text-sm text-stone-500">
                No chats yet.
              </p>
            )}
            <button
              className="mt-3 text-xs font-medium underline"
              onClick={() => setDock("panel")}
            >
              Back to chat
            </button>
          </section>
        ) : (
          <div
            ref={log}
            className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain"
          >
            {!chat.length ? (
              <div className="my-auto flex flex-col items-center px-5 py-6 text-center">
                <CopilotAvatar size="empty" />
                <h3 className="text-lg font-semibold tracking-tight text-slate-950">
                  {level === "off"
                    ? "Copilot is off"
                    : sketching
                      ? "What would you like to sketch?"
                      : design
                        ? "What would you like to make?"
                        : hardware
                          ? "What are you building?"
                          : notebook
                            ? "What do you want to test?"
                            : "What are you working on?"}
                </h3>
                <p className="mt-1.5 max-w-72 text-[13px] leading-5 text-stone-500">
                  {level === "off"
                    ? "Choose an assistance level to continue."
                    : "Step " + (work.step + 1) + " · " + board.name}
                </p>
                {!signedIn ? (
                  <div className="mt-4 max-w-72 space-y-5">
                    <p className="text-[13px] leading-5 text-stone-600">
                      {sketching
                        ? "Plan a diagram or ask about a selection. Review any proposed edits before applying them."
                        : design
                          ? "Learn how to place and size shapes, explore motion or review suggested changes."
                          : hardware
                            ? "Ask about a wire, check your code or review changes before a test run."
                            : notebook
                              ? "Ask about a cell, explore your training data or compare model results."
                              : "Get a hint, check your code or review a test run."}
                    </p>
                    {status === "loading" ? (
                      <LoaderCircle
                        className="mx-auto animate-spin"
                        size={16}
                      />
                    ) : (
                      <a
                        className="inline-block rounded-xl bg-slate-950 px-4 py-2.5 text-[13px] font-medium text-white hover:bg-slate-800"
                        href={signIn}
                      >
                        Sign in with Commons to ask for help
                      </a>
                    )}
                  </div>
                ) : (
                  level !== "off" &&
                  !paused && (
                    <div className="mt-6 w-full max-w-80 space-y-2">
                      {prompts.map((prompt) => (
                        <button
                          key={prompt}
                          onClick={() => void ask(prompt)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-3.5 py-3 text-left text-[13px] leading-5 text-slate-800 transition hover:border-stone-300 hover:bg-stone-50"
                        >
                          {prompt}
                          <ArrowRight
                            size={14}
                            className="shrink-0 text-stone-400"
                          />
                        </button>
                      ))}
                    </div>
                  )
                )}
              </div>
            ) : (
              <div
                role="log"
                aria-label="Chat messages"
                className="space-y-5 p-4 text-[14px] leading-[1.6] wrap-anywhere text-slate-800"
              >
                {chat.map((m, i) =>
                  m.role === "user" ? (
                    <div
                      key={i}
                      className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-tr-sm bg-lime-100 px-3.5 py-2.5 whitespace-pre-wrap"
                    >
                      {m.content}
                    </div>
                  ) : (
                    <div key={i}>
                      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-900">
                        <CopilotAvatar size="message" />
                        Copilot
                      </div>
                      <div className="lab-reply">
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
                      {m.decision && (
                        <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-stone-500">
                          <Check size={14} />
                          {m.decision}
                        </p>
                      )}
                    </div>
                  ),
                )}
                {busy && (
                  <p
                    role="status"
                    className="flex items-center gap-2 text-xs text-stone-500"
                  >
                    <CopilotAvatar size="message" />
                    <LoaderCircle className="animate-spin" size={14} />
                    Checking your project…
                  </p>
                )}
                {pending && (
                  <fieldset disabled={applying} className="min-w-0">
                    <CoachReview
                      base={pending.base}
                      change={pending.change}
                      fresh={fresh}
                      approve={() => finishReview(true)}
                      dismiss={() => finishReview(false)}
                    />
                  </fieldset>
                )}
              </div>
            )}
            {issue && (
              <p
                role="alert"
                className="mx-3 mb-2 rounded-xl bg-red-50 p-3 text-xs text-red-800"
              >
                {issue}
              </p>
            )}
          </div>
        ))}
      {signedIn &&
        (!expanded || view === "panel") &&
        (paused ? (
          <p className="p-4 text-center text-xs text-stone-600">
            Chat is paused with this lab.
          </p>
        ) : (
          <>
            {expanded && !chat.length && level !== "off" && (
              <p className="px-5 text-center text-[11px] leading-4 text-stone-500">
                Copilot sees your step,{" "}
                {work.project.sketch || sketching ? "sketch, " : ""}
                {work.project.model || design ? "3D model, " : ""}
                {work.project.board !== "model" &&
                work.project.board !== "sketch"
                  ? "code, "
                  : ""}
                {hardware ? "wiring, " : ""}notes and recent output.
              </p>
            )}
            <CoachComposer
              work={work}
              sketching={sketching}
              design={design}
              level={level}
              ceiling={ceiling}
              choose={choose}
              target={target}
              focusOn={focusOn}
              value={input}
              edit={setInput}
              ask={() => void ask(input)}
              busy={busy}
              stop={() => request.current?.abort()}
              output={!!output}
              expanded={expanded}
            />
          </>
        ))}
    </ResizablePanel>
  );
}
