import { commonsRequest } from "../commons-connection";
import { labModels, type CopilotModel } from "@/lib/code-lab/copilot-models";
import { workspaceView, takeScreenStill } from "./visual-context";
import { activeProject, isArtifact } from "@/lib/code-lab/studio";
import { canSee, canAttach } from "@/lib/code-lab/vision";
import { Eye, EyeOff, MonitorUp } from "lucide-react";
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
  toolEnabled,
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
  simulator: { active: boolean; time: number; values: number[] };
  modelKey: CopilotModel;
  setModelKey: (next: CopilotModel) => void;
  allowedModels: CopilotModel[];
  vision: boolean;
  setVision: (v: boolean) => void;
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
  simulator,
  vision,
  setVision,
  modelKey,
  setModelKey,
  allowedModels,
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
  const [screen, setScreen] = useState("");
  const [capturing, capture] = useState(false);
  const [automatic, automate] = useState(false);
  const maySee = canSee(room);
  const mayShare = canAttach(room);
  const visual = vision && maySee;
  const mayAuto = !room || room.manages || room.settings.tools?.auto === true;
  const current = activeProject(work.project);
  const board = boards[current.board];
  const surface = work.project.studio?.open ?? "home";
  const latest = useRef({
    work,
    paused,
    level,
    automatic,
    mayAuto,
    revision: room?.revision,
  });
  useEffect(() => {
    latest.current = {
      work,
      paused,
      level,
      automatic,
      mayAuto,
      revision: room?.revision,
    };
  });
  useEffect(() => {
    if (!mayShare || !visual || !expanded || paused || level === "off") {
      const timer = setTimeout(() => setScreen(""), 0);
      return () => clearTimeout(timer);
    }
  }, [mayShare, visual, expanded, paused, level]);
  async function attach() {
    capture(true);
    setIssue("");
    try {
      setScreen(await takeScreenStill());
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotAllowedError"))
        setIssue(
          "Couldn’t capture that tab. Try sharing a browser tab from a desktop browser.",
        );
    } finally {
      capture(false);
    }
  }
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
    setScreen("");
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
    if (capturing) return;
    const message = (
      (target ? "[" + target.slice(0, 920) + "]\n" : "") + question.trim()
    ).slice(0, 1500);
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
      const snapshot = visual
        ? await workspaceView(work.project.sketch)
        : undefined;
      if (snapshot && mayShare && screen) {
        snapshot.screen = screen;
        setScreen("");
      }
      const response = await commonsRequest("/api/code-lab/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          id,
          lesson,
          review,
          sketching,
          visual: snapshot,
          simulator,
          modelKey,
          work:
            design && !work.project.model && current === work.project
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
      const live = latest.current;
      if (
        answer.proposal &&
        !answer.proposal.run &&
        !answer.proposal.command &&
        automatic &&
        mayAuto &&
        live.automatic &&
        live.mayAuto &&
        level === "run" &&
        live.level === level &&
        !live.paused &&
        work.project === live.work.project &&
        work.step === live.work.step &&
        work.note === live.work.note &&
        live.revision === room?.revision &&
        !review
      ) {
        await apply(answer.proposal, level);
        setChat([
          ...sent,
          {
            role: "assistant",
            content: answer.reply,
            decision: "Changes applied · Undo available",
          },
        ]);
        return;
      }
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
  const picker = (
    <label className="flex min-w-0 items-center gap-2 text-xs text-stone-600">
      <span>Model</span>
      <select
        className="min-w-0 max-w-full rounded-md border border-stone-200 px-1 py-1 text-xs"
        value={modelKey}
        aria-label="Copilot model"
        disabled={busy || applying || allowedModels.length < 2}
        onChange={(e) => {
          setPending(null);
          setModelKey(e.target.value as CopilotModel);
        }}
      >
        {allowedModels.map((k) => (
          <option key={k} value={k}>
            {labModels[k].label}
          </option>
        ))}
      </select>
    </label>
  );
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
      : isArtifact(surface)
        ? [
            "Review what I’ve built.",
            ...(level === "build" || level === "run"
              ? [
                  surface === "audio"
                    ? "Turn the storyboard into a spoken script."
                    : surface === "music"
                      ? "Design a soundtrack for this project."
                      : surface === "video"
                        ? "Improve this storyboard with a clear opening and ending."
                        : surface === "game"
                          ? "Add a level and an end screen to my game."
                          : surface === "web"
                            ? "Make this page work beautifully on mobile."
                            : "Turn my artwork into a realistic image.",
                ]
              : []),
          ]
        : sketching
          ? [
              "Help me plan this diagram.",
              "What connection is missing?",
              ...(level === "build" || level === "run"
                ? [
                    "Enhance my sketch while keeping its pose.",
                    "Turn this into an editable 3D model.",
                  ]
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
            {picker}
            <p className="text-xs text-stone-500">
              Applies to chat and live hints in this lab. Model access and
              credit use depend on your Commons plan.
            </p>
            {maySee && (
              <label className="flex gap-2 items-start py-2 text-xs">
                <input
                  type="checkbox"
                  checked={vision}
                  onChange={(e) => setVision(e.target.checked)}
                />{" "}
                Include a picture of the active workspace with messages and live
                hints
              </label>
            )}
            {mayAuto && level === "run" && (
              <label className="flex gap-2 items-start py-2 text-xs">
                <input
                  type="checkbox"
                  checked={automatic}
                  onChange={(e) => automate(e.target.checked)}
                />{" "}
                Apply reversible project edits automatically. Runs, class
                actions, uploads and spending still require approval.
              </label>
            )}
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
                      {!toolEnabled(room.settings.tools, k as LabTool)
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
                          {i === chat.length - 1 &&
                            m.decision !== "Suggestion dismissed" && (
                              <button
                                onClick={() =>
                                  void ask(
                                    "Inspect the current result against my request. Tell me what worked and identify any remaining issue.",
                                  )
                                }
                                className="ml-auto text-teal-800 underline"
                              >
                                Check result
                              </button>
                            )}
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
            {expanded && !chat.length && level !== "off" && maySee && (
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
            {expanded && level !== "off" && (
              <div className="mx-4 mb-1">{picker}</div>
            )}
            {expanded && level !== "off" && maySee && (
              <div className="mx-4 mb-1 text-[11px] text-stone-600">
                {visual && screen && mayShare && (
                  <div className="flex items-center gap-2 p-2 rounded-lg bg-stone-100 mb-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      alt="Tab still to send once"
                      src={screen}
                      className="h-14 w-24 object-contain"
                    />
                    <span>Send once</span>
                    <button
                      className="ml-auto"
                      aria-label="Remove tab still"
                      onClick={() => setScreen("")}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <button
                    aria-pressed={visual}
                    onClick={() => setVision(!vision)}
                    title="Include the active drawing, circuit, 3D or storyboard view with your next message"
                    className="flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-stone-100"
                  >
                    {visual ? <Eye size={14} /> : <EyeOff size={14} />}
                    {visual ? "Workspace view on" : "Visuals off"}
                  </button>
                  {visual && mayShare && (
                    <button
                      className="flex items-center gap-1 hover:underline"
                      title="Choose a tab, window or screen and review one still before sending it"
                      disabled={capturing || busy}
                      onClick={() => void attach()}
                    >
                      <MonitorUp size={14} />
                      {capturing ? "Capturing…" : "Attach screen"}
                    </button>
                  )}
                </div>
              </div>
            )}
            {expanded &&
              level === "hint" &&
              (ceiling === "build" || ceiling === "run") &&
              !busy &&
              !input &&
              chat.at(-1)?.role === "assistant" &&
              chat.at(-2)?.role === "user" && (
                <div className="px-4 pb-1 text-xs text-stone-500">
                  Hints only ·{" "}
                  <button
                    className="text-teal-800 underline"
                    onClick={() => {
                      choose("build");
                      setInput(chat.at(-2)?.content ?? "");
                    }}
                  >
                    Switch to build and reuse my request
                  </button>
                </div>
              )}
            <CoachComposer
              work={{ ...work, project: current }}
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
