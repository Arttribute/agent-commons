"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Cpu,
  FlaskConical,
  GraduationCap,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { lessons, type Lesson } from "@/lib/code-lab/lessons";
import {
  available,
  boards,
  parts,
  projectSchema,
  workSchema,
  type Work,
  type Room,
  type Project,
  type Kind,
} from "@/lib/code-lab/project";
import { runProject } from "@/lib/code-lab/runner";
import { Button } from "@/components/ui/button";
import { Circuit, Palette, download } from "./circuit";
import { Monitor, Editor } from "./editor";
import { Notebook } from "./notebook";
import { Classroom, classroom, ClassroomAccessError } from "./classroom";
import { Coach } from "./coach";
import "./lab.css";

const storage = (lesson: Lesson) => "commonlab:code:v1:" + lesson.id;
function readLocal(lesson: Lesson) {
  try {
    const data = workSchema.safeParse(
      JSON.parse(localStorage.getItem(storage(lesson)) || "null"),
    );
    if (data.success && data.data.project.board === lesson.starter.board)
      return data.data;
  } catch {}
  return null;
}

export function CodeLab({
  lesson,
  workspaceId,
}: {
  lesson?: Lesson;
  workspaceId?: string;
}) {
  const [room, setRoom] = useState<Room>();
  const [initial, setInitial] = useState<Work>();
  const [issue, setIssue] = useState("");
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const id = ++sequence.current;
    try {
      if (lesson) {
        setInitial(
          readLocal(lesson) ?? { project: lesson.starter, note: "", step: 0 },
        );
      } else if (workspaceId) {
        const data = await classroom<Room>(workspaceId);
        if (sequence.current !== id) return;
        setRoom(data);
        setInitial(
          (old) =>
            old ||
            data.saved || {
              project: data.settings.starter,
              note: "",
              step: data.settings.step,
            },
        );
      }
      setIssue("");
    } catch (e) {
      if (sequence.current === id) {
        if (e instanceof ClassroomAccessError) {
          setRoom(undefined);
          setInitial(undefined);
        }
        setIssue(e instanceof Error ? e.message : "Lab unavailable.");
      }
    }
  }, [workspaceId, lesson]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    const interval = workspaceId
      ? setInterval(() => {
          if (!document.hidden) void load();
        }, 6000)
      : undefined;
    function refresh() {
      if (!document.hidden && workspaceId) void load();
    }
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, workspaceId]);
  if (!initial)
    return (
      <div className="m-auto max-w-sm space-y-4 p-6 text-center">
        {issue ? (
          <>
            <p>{issue}</p>
            <a
              className="block underline"
              href={
                "/auth/signin?callbackUrl=" +
                encodeURIComponent("/labs/" + workspaceId)
              }
            >
              Sign in to CommonLab
            </a>
            <Link className="block text-sm" href="/labs">
              Explore public lessons
            </Link>
          </>
        ) : (
          <LoaderCircle className="animate-spin" aria-label="Loading lab" />
        )}
      </div>
    );
  return (
    <Workbench
      initial={initial}
      lesson={lesson}
      room={room}
      reload={load}
      issue={issue}
    />
  );
}

function Workbench({
  initial,
  lesson,
  room,
  reload,
  issue,
}: {
  initial: Work;
  lesson?: Lesson;
  room?: Room;
  reload: () => Promise<void>;
  issue: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [tab, setTab] = useState("Guide");
  const [panel, setPanel] = useState("Lab");
  const [selected, select] = useState(0);
  const [output, setOutput] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [time, setTime] = useState(0);
  const [active, setActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [sound, setSound] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [previous, setPrevious] = useState<Project>();
  const [kernel, setKernel] = useState({ key: 0, run: false });
  const player = useRef<ReturnType<typeof runProject> | null>(null);
  const audio = useRef<{
    context: AudioContext;
    tone: OscillatorNode;
    gain: GainNode;
  } | null>(null);
  const picker = useRef<HTMLDialogElement>(null);
  const { project } = draft;
  const { board, components } = project;
  const notebook = board === "notebook";
  const hardware = boards[board].pins.length > 0;
  const title = room?.title ?? lesson!.title;
  const steps = room?.settings.steps ?? lesson!.steps;
  const starter = room?.settings.starter ?? lesson!.starter;
  const guided = room?.settings.pace === "guided";
  const step = Math.min(
    steps.length - 1,
    guided ? room.settings.step : draft.step,
  );
  const work = { ...draft, step };
  const paused = Boolean(issue || (!room?.manages && room?.settings.paused));
  const ceiling = room?.ceiling ?? "run";
  const nav = room?.manages
    ? "/educator/courses/" + room.courseSlug + "/labs"
    : room
      ? "/courses/" + room.courseSlug + "/materials"
      : "/";
  useEffect(() => {
    if (lesson) {
      try {
        localStorage.setItem(storage(lesson), JSON.stringify(draft));
      } catch {
        const t = setTimeout(() => setSaveError(true), 0);
        return () => clearTimeout(t);
      }
    }
  }, [draft, lesson]);
  const stop = useCallback(() => {
    player.current?.stop();
    player.current = null;
    if (audio.current) audio.current.gain.gain.value = 0;
    setActive(false);
    setLoading(false);
    setFrozen(false);
  }, []);
  useEffect(() => {
    if (paused) {
      const t = setTimeout(stop, 0);
      return () => clearTimeout(t);
    }
  }, [paused, stop]);
  useEffect(
    () => () => {
      player.current?.stop();
      void audio.current?.context.close();
    },
    [],
  );
  const buzz = levels[components.findIndex((c) => c.kind === "buzzer")] || 0;
  useEffect(() => {
    if (!audio.current) return;
    const { tone, gain, context } = audio.current;
    tone.frequency.value = Math.min(6000, buzz);
    gain.gain.setTargetAtTime(
      active && sound && !frozen && buzz ? 0.025 : 0,
      context.currentTime,
      0.01,
    );
  }, [active, buzz, sound, frozen]);
  function toggleSound() {
    if (!audio.current) {
      const context = new AudioContext(),
        tone = context.createOscillator(),
        gain = context.createGain();
      gain.gain.value = 0;
      tone.connect(gain).connect(context.destination);
      tone.start();
      audio.current = { context, tone, gain };
    }
    void audio.current.context.resume();
    setSound(!sound);
  }
  function change(next: Project, replace = false) {
    if (paused) return;
    if (!notebook || replace) {
      stop();
      setLevels([]);
      setTime(0);
      setInfo("");
      setError(false);
      setOutput("");
    }
    if (replace) {
      select(0);
      setKernel((k) => ({ key: k.key + 1, run: false }));
    }
    setPrevious(project);
    setDraft((d) => ({ ...d, project: next }));
  }
  function run(p: Project) {
    if (paused) return;
    stop();
    setError(false);
    setOutput("");
    setLevels([]);
    setTime(0);
    setInfo("");
    if (notebook) {
      setKernel((k) => ({ key: k.key + 1, run: true }));
      return;
    }
    setPanel("Lab");
    const loose = p.components.find((c) => c.pins.includes(null));
    if (loose || !p.code.trim()) {
      setError(true);
      setOutput(
        loose
          ? "Connect the open pin on " +
              parts[loose.kind].name +
              " before running."
          : "Enter a program to run.",
      );
      return;
    }
    setActive(true);
    setLoading(true);
    player.current = runProject(p, (event) => {
      switch (event.type) {
        case "ready":
          setInfo(event.info);
          setLoading(false);
          break;
        case "frame":
          setLevels(event.values);
          setTime(event.time);
          if (event.text) setOutput((log) => (log + event.text).slice(-8000));
          break;
        case "done":
          stop();
          break;
        case "error":
          setError(true);
          setOutput((log) => log + "\n" + event.text);
          stop();
          break;
      }
    });
  }
  function add(kind: Kind) {
    if (paused || components.length >= 8) return;
    const free = available(board, kind).filter(
      (n) => !components.some((c) => c.pins.includes(n)),
    );
    const pins = parts[kind].ports.map((_, i) => free[i] ?? null);
    change({
      ...project,
      components: [
        ...components,
        {
          kind,
          pins,
          value: kind === "sonar" ? 100 : kind === "dial" ? 50 : 0,
        },
      ],
    });
    select(components.length);
    setPanel("Lab");
  }
  function input(index: number, value: number) {
    if (paused) return;
    const next = components.map((c, i) => (i === index ? { ...c, value } : c));
    player.current?.inputs(next);
    setDraft((d) => ({ ...d, project: { ...d.project, components: next } }));
  }
  function show(tab: string) {
    setTab(tab);
    setPanel("Help");
  }
  async function importProject(file: File) {
    try {
      if (file.size > 180000) throw Error();
      const source = await file.text();
      const candidate = projectSchema.parse(
        file.name.endsWith(".json")
          ? JSON.parse(source)
          : { ...project, code: source, blocks: undefined },
      );
      if (
        candidate.board !== board ||
        (notebook && !file.name.endsWith(".json"))
      )
        throw Error();
      if (
        !window.confirm(
          "Open this project in place of the current one? It stays idle until you run it.",
        )
      )
        return;
      change(candidate, true);
    } catch {
      window.alert(
        "Choose a CommonLab project for this board or language, with up to 24,000 characters of code.",
      );
    }
  }
  function reset() {
    if (
      !window.confirm(
        "Restore the starter code and parts? You can undo this change.",
      )
    )
      return;
    change(starter, true);
    setDraft((d) => ({ ...d, step: 0 }));
  }
  const tabs = [
    { label: "Guide", icon: BookOpen },
    ...(room ? [{ label: "Class", icon: GraduationCap }] : []),
    { label: "Copilot", icon: Sparkles },
  ];
  const track = hardware ? "robotics" : notebook ? "models" : "coding";
  return (
    <main className="code-lab flex h-dvh min-h-0 flex-col bg-white text-sm text-stone-900">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-stone-200 px-3 py-2 sm:px-5">
        <Link
          aria-label="Back to CommonLab"
          href={nav}
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-stone-900 text-white">
            <FlaskConical size={16} />
          </span>
          <span className="hidden xl:inline">CommonLab</span>
        </Link>
        <span className="h-6 w-px bg-stone-200" />
        {room ? (
          <h1 className="max-w-52 truncate font-semibold">{title}</h1>
        ) : (
          <button
            onClick={() => picker.current?.showModal()}
            className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 hover:bg-stone-100"
            aria-label="Choose a lesson"
          >
            <BookOpen size={15} />
            <span className="font-medium">Lessons</span>
            <h1 className="ml-2 hidden max-w-60 truncate text-stone-600 md:block">
              {title}
            </h1>
            <ChevronDown size={15} />
          </button>
        )}
        <span className="hidden items-center gap-1.5 rounded-md bg-[#ccf3ec] px-2 py-1 text-xs font-medium sm:flex">
          {hardware ? <Cpu size={14} /> : <Code2 size={14} />}
          {boards[board].name}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {room && !room.manages && (
            <Button size="sm" icon={Save} onClick={() => show("Class")}>
              My work
            </Button>
          )}
          <button
            className="lab-tool"
            title="Undo last change"
            aria-label="Undo last change"
            disabled={paused || !previous}
            onClick={() => previous && change(previous, true)}
          >
            <Undo2 size={16} />
          </button>
          <button
            className="lab-tool"
            title="Reset to starter"
            aria-label="Reset to starter"
            disabled={paused}
            onClick={reset}
          >
            <RotateCcw size={15} />
          </button>
          {components.some((c) => c.kind === "buzzer") && (
            <button
              className="lab-tool"
              aria-label={sound ? "Mute buzzer" : "Enable sound"}
              onClick={toggleSound}
            >
              {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          )}
          {active && board === "uno" && !loading && (
            <button
              className="lab-tool"
              aria-label={frozen ? "Resume" : "Pause"}
              onClick={() => {
                player.current?.pause(!frozen);
                setFrozen(!frozen);
              }}
            >
              {frozen ? <Play size={15} /> : <Pause size={15} />}
            </button>
          )}
          {!notebook && (
            <button
              disabled={paused}
              className={
                "ml-1 inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold " +
                (active
                  ? "bg-red-100 text-red-900"
                  : "bg-[#b8f56d] text-stone-950 hover:bg-[#a3e658]")
              }
              onClick={() => (active ? stop() : run(project))}
            >
              {active ? (
                <Square size={13} fill="currentColor" />
              ) : (
                <Play size={13} fill="currentColor" />
              )}
              {active ? "Stop" : "Run"}
            </button>
          )}
        </div>
      </header>
      {(paused || room?.settings.paused) && (
        <p role="alert" className="bg-amber-100 px-4 py-2 text-center text-xs">
          {issue ||
            "Class paused by educator. Learners can review the current step."}
        </p>
      )}
      <div className="flex border-b border-stone-200 bg-white p-1 lg:hidden">
        {["Help", "Lab", ...(hardware ? ["Code"] : [])].map((p) => (
          <button
            key={p}
            onClick={() => setPanel(p)}
            className={
              "flex-1 rounded-lg px-2 py-1 text-sm " +
              (p === panel ? "bg-stone-900 text-white" : "")
            }
          >
            {p === "Help"
              ? hardware
                ? "Guide & parts"
                : "Guide & AI"
              : p === "Lab"
                ? hardware
                  ? "Circuit"
                  : notebook
                    ? "Notebook"
                    : "Code"
                : p}
          </button>
        ))}
      </div>
      {error && (
        <div
          className="bg-red-50 p-2 text-xs text-red-700 lg:hidden"
          onClick={() => hardware && setPanel("Code")}
        >
          {output.slice(0, 150)}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside
          className={
            (panel === "Help" ? "flex" : "hidden") +
            " w-full shrink-0 flex-col border-r border-stone-200 bg-white lg:flex lg:w-[252px] xl:w-[286px]"
          }
        >
          <div className="flex gap-1 border-b border-stone-200 p-2">
            {tabs.map(({ label, icon: Icon }) => (
              <button
                key={label}
                aria-pressed={tab === label}
                className={
                  "flex flex-1 items-center justify-center gap-1 rounded-md px-1 py-1.5 text-xs font-medium " +
                  (tab === label
                    ? "bg-stone-100 text-stone-900"
                    : "text-stone-500 hover:bg-stone-50")
                }
                onClick={() => setTab(label)}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {tab === "Guide" && (
              <>
                <p className="mb-2 text-[11px] font-semibold tracking-wide text-teal-700 uppercase">
                  {room
                    ? guided
                      ? "Educator guided"
                      : "Class practice"
                    : "Self-guided"}{" "}
                  · {track}
                </p>
                <h2 className="text-lg leading-6 font-semibold tracking-tight">
                  {title}
                </h2>
                <p className="mt-1 text-[13px] leading-5 text-stone-600 whitespace-pre-wrap">
                  {room?.instructions || lesson?.goal}
                </p>
                <div className="mt-3 rounded-xl bg-[#f4f5f2] p-3">
                  <div className="mb-2 flex gap-1">
                    {steps.map((_, i) => (
                      <span
                        key={i}
                        className={
                          "h-1 flex-1 rounded-full " +
                          (i <= step ? "bg-teal-700" : "bg-stone-200")
                        }
                      />
                    ))}
                  </div>
                  <strong className="text-xs">
                    Step {step + 1} of {steps.length}
                  </strong>
                  <p className="mt-1 text-[13px] leading-5">{steps[step]}</p>
                  {guided ? (
                    <button
                      className="mt-3 text-xs font-semibold text-teal-800"
                      onClick={() => show("Class")}
                    >
                      {room?.manages
                        ? "Move the class forward →"
                        : "Follow your educator · My work →"}
                    </button>
                  ) : (
                    <div className="mt-3 flex items-center justify-between">
                      <button
                        aria-label="Previous step"
                        disabled={step === 0}
                        onClick={() =>
                          setDraft((d) => ({ ...d, step: step - 1 }))
                        }
                      >
                        <ChevronLeft size={17} />
                      </button>
                      {step + 1 < steps.length ? (
                        <button
                          className="flex items-center gap-1 text-xs font-semibold"
                          onClick={() =>
                            setDraft((d) => ({ ...d, step: step + 1 }))
                          }
                        >
                          Next step <ChevronRight size={14} />
                        </button>
                      ) : (
                        <button
                          className="text-xs font-semibold"
                          onClick={() =>
                            room ? show("Class") : picker.current?.showModal()
                          }
                        >
                          {room ? "Visit class" : "More lessons"} →
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {ceiling !== "off" && (
                  <button
                    className="mt-3 flex w-full items-center gap-2 rounded-lg border border-teal-200 px-3 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50"
                    onClick={() => show("Copilot")}
                  >
                    <Sparkles size={14} />
                    Learn with the copilot
                  </button>
                )}
                {hardware && (
                  <fieldset disabled={paused}>
                    <Palette project={project} add={add} />
                  </fieldset>
                )}
                <details className="mt-4 text-xs leading-5 text-stone-600">
                  <summary className="cursor-pointer font-semibold">
                    How this lab works
                  </summary>
                  <p className="mt-2">
                    {hardware
                      ? "Click a module to select it. Drag it to move it. Click a signal dot, then a board pin to rewire. Only the signal connections are simulated. "
                      : ""}
                    {board === "uno"
                      ? "AVR GCC compiles your C++ in the browser. The first run downloads the compiler from npm (about 11 MB). Use setup and loop, and declare helper functions before calling them."
                      : board === "javascript"
                        ? "Use console.log to print. This worker has no page or network access."
                        : "MicroPython runs in your browser. There is no pip or network access. " +
                          (board === "pico"
                            ? "Use Pin, ADC, PWM and asyncio.sleep to keep the controls responsive."
                            : "Numerical arrays are available in notebooks via ulab.")}
                  </p>
                  <a
                    className="underline"
                    href="/code-runtime/licenses.txt"
                    target="_blank"
                    rel="noopener"
                  >
                    Runtime credits
                  </a>
                </details>
                <button
                  className="mt-3 text-xs text-stone-500 underline"
                  onClick={() =>
                    download(
                      "commonlab-project.json",
                      JSON.stringify(project, null, 2),
                    )
                  }
                >
                  Export project
                </button>
                <label className="ml-3 cursor-pointer text-xs text-stone-500 underline">
                  Import project
                  <input
                    className="sr-only"
                    type="file"
                    disabled={paused}
                    accept={
                      notebook
                        ? ".json"
                        : ".json,." + boards[board].file.split(".").pop()
                    }
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void importProject(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </>
            )}
            {room && tab === "Class" && (
              <Classroom
                room={room}
                work={work}
                output={output}
                reload={reload}
                note={(note) => setDraft((d) => ({ ...d, note }))}
                load={(p) => {
                  change(p, true);
                  setPanel("Lab");
                }}
              />
            )}
            <div hidden={tab !== "Copilot"}>
              <Coach
                id={room?.id}
                lesson={lesson?.id}
                work={work}
                output={output}
                ceiling={ceiling}
                apply={(proposal) => {
                  if (paused) return;
                  change(proposal.project, true);
                  setPanel("Lab");
                  if (proposal.run) run(proposal.project);
                }}
              />
            </div>
          </div>
        </aside>
        {hardware && (
          <fieldset
            disabled={paused}
            className={
              (panel === "Lab" ? "block" : "hidden") +
              " min-w-0 flex-1 lg:block"
            }
          >
            <Circuit
              project={project}
              values={levels}
              change={change}
              select={select}
              selected={selected}
              input={input}
            />
          </fieldset>
        )}
        {notebook ? (
          <section
            className={
              (panel === "Lab" ? "block" : "hidden") +
              " min-w-0 flex-1 lg:block"
            }
          >
            <Notebook
              key={kernel.key}
              project={project}
              change={change}
              report={setOutput}
              paused={paused}
              autoRun={kernel.run}
            />
          </section>
        ) : (
          <fieldset
            disabled={paused}
            className={
              ((hardware ? panel === "Code" : panel === "Lab")
                ? "flex"
                : "hidden") +
              " min-w-0 flex-col bg-[#18212a] lg:flex " +
              (hardware ? "w-full lg:w-[36%] lg:min-w-[352px]" : "flex-1")
            }
          >
            <Editor project={project} change={change} />
            <Monitor
              output={output}
              error={error}
              serial={hardware}
              clear={() => setOutput("")}
            />
          </fieldset>
        )}
      </div>
      <footer className="flex min-h-7 items-center gap-3 border-t border-stone-200 bg-white px-4 py-1 text-[11px] text-stone-600">
        <span className="flex items-center gap-1.5">
          {loading ? (
            <LoaderCircle className="animate-spin" size={12} />
          ) : (
            <i
              className={
                "h-2 w-2 rounded-full " +
                (error ? "bg-red-500" : active ? "bg-teal-600" : "bg-stone-300")
              }
            />
          )}
          {error
            ? "Check output"
            : loading
              ? board === "uno"
                ? "Loading AVR GCC · compiling…"
                : "Starting…"
              : active
                ? (frozen ? "Paused" : "Running") +
                  " · " +
                  time.toFixed(1) +
                  "s"
                : notebook
                  ? "Notebook"
                  : "Ready"}
        </span>
        <span className="hidden sm:inline">{info}</span>
        {lesson ? (
          <span className="ml-auto inline-flex items-center gap-1">
            {!saveError && <Check size={13} />}
            {saveError
              ? "Storage unavailable · export your project"
              : "Saved in this browser"}
          </span>
        ) : (
          <button className="ml-auto" onClick={() => show("Class")}>
            {room?.manages
              ? "Class controls"
              : room?.feedback
                ? "View feedback"
                : "Save or submit in Class"}
          </button>
        )}
      </footer>
      <dialog
        ref={picker}
        className="m-auto max-h-[90dvh] w-[min(92vw,760px)] rounded-2xl bg-white p-5 text-stone-900 shadow-2xl backdrop:bg-black/35"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Choose a lesson</h2>
          <button
            aria-label="Close lessons"
            onClick={() => picker.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-sm text-stone-500">
          Each lesson saves its own project in this browser.
        </p>
        {["Robotics", "Model notebooks", "Code playgrounds"].map((group, i) => (
          <section key={group} className="mt-5">
            <h3 className="mb-2 text-sm font-semibold">{group}</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {lessons
                .filter(
                  (item) =>
                    (boards[item.starter.board].pins.length
                      ? 0
                      : item.starter.board === "notebook"
                        ? 1
                        : 2) === i,
                )
                .map((item) => (
                  <Link
                    key={item.id}
                    href={"/labs?lesson=" + item.id}
                    onClick={() => picker.current?.close()}
                    className={
                      "rounded-xl border p-3 hover:border-teal-600 " +
                      (item.id === lesson?.id
                        ? "border-teal-600 bg-teal-50"
                        : "border-stone-200")
                    }
                  >
                    <span className="mb-2 block text-[11px] text-teal-800">
                      {boards[item.starter.board].name}
                    </span>
                    <strong>{item.title}</strong>
                    <p className="mt-1 text-xs leading-4 text-stone-500">
                      {item.goal}
                    </p>
                  </Link>
                ))}
            </div>
          </section>
        ))}
      </dialog>
    </main>
  );
}
