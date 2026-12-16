"use client";
import type { PartDefinition } from "@/lib/code-lab/part-definition";
import { paletteDefinitions } from "@/lib/code-lab/part-library";
import {
  languageOf,
  languageInfo,
  languageHelp,
  usesAVR,
} from "@/lib/code-lab/languages";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  BookOpen,
  PenLine,
  ArrowLeft,
  Box,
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
  Square,
  Undo2,
  Redo2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  PanelRightClose,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { lessons, type Lesson } from "@/lib/code-lab/lessons";
import {
  maxParts,
  firstCodeView,
  type Point,
  boards,
  projectSchema,
  workSchema,
  type Work,
  type Room,
  type Project,
  type Kind,
} from "@/lib/code-lab/project";
import {
  normalized,
  resolveCircuit,
  withWiring,
  addPart,
} from "@/lib/code-lab/wiring";
import { runProject } from "@/lib/code-lab/runner";
import { Button } from "@/components/ui/button";
import { Circuit, Palette, ModelStudio, download, partsCSV } from "./circuit";
import { Guidance } from "./guidance-panel";
import { StudioMenu, StudioTabs } from "./studio-menu";
import { StudioArtifact } from "./studio-artifact";
import { modelKeys, type CopilotModel } from "@/lib/code-lab/copilot-models";
import { ExportKit } from "./export-kit";
import { useTogether } from "./together";
import { reconcile } from "@/lib/code-lab/together";
import { Notes } from "./studio-notes";
import {
  activeProject,
  mergeProject,
  createInStudio,
  isArtifact,
  moveTo,
} from "@/lib/code-lab/studio";
import {
  surfaceLabels,
  type Creation,
  type Surface,
} from "@/lib/code-lab/studio-schema";
import { SketchBoard, type SketchControls } from "./sketch-board";
import { exportSketch } from "./sketch-art";
import { Monitor, Editor } from "./editor";
import { CodeViewProvider } from "./block-editor";
import { Notebook, type NotebookControls } from "./notebook";
import type { ModelControls } from "./model-studio";
import { notebookFile } from "@/lib/code-lab/notebook";
import { classChanges, type Recipient } from "@/lib/code-lab/commands";
import { allowedLevel, type Proposal } from "@/lib/code-lab/assistance";
import {
  useLessonLibrary,
  CourseLessons,
  CreateLesson,
} from "./lesson-library";
import { Classroom, classroom, ClassroomAccessError } from "./classroom";
import { Coach, type Dock } from "./coach";
import { CopilotAvatar } from "@/components/copilot/copilot-chrome";
import "@agent-commons/ui/styles.css";
import "./lab.css";

const emptySketch: NonNullable<Project["sketch"]> = [];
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
  start3D,
}: {
  lesson?: Lesson;
  workspaceId?: string;
  start3D?: boolean;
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
              Explore practice templates
            </Link>
          </>
        ) : (
          <LoaderCircle className="animate-spin" aria-label="Loading lab" />
        )}
      </div>
    );
  return (
    <CodeViewProvider
      key={room?.id ?? lesson?.id}
      initial={
        room?.settings.defaultCodeView ?? firstCodeView(initial.project.board)
      }
    >
      <Workbench
        initial={initial}
        start3D={start3D ?? Boolean(initial.project.model)}
        lesson={lesson}
        room={room}
        reload={load}
        issue={issue}
      />
    </CodeViewProvider>
  );
}

function Workbench({
  initial,
  start3D,
  lesson,
  room,
  reload,
  issue,
}: {
  initial: Work;
  start3D: boolean;
  lesson?: Lesson;
  room?: Room;
  reload: () => Promise<void>;
  issue: string;
}) {
  const [draft, setDraft] = useState(() => ({
    ...initial,
    project: normalized(initial.project),
  }));
  const [left, setLeft] = useState(true),
    [right, setRight] = useState(true);
  const [dock, setDock] = useState<Dock>("compact");
  const [target, setTarget] = useState("");
  const [review, setReview] = useState<Recipient>();
  function focusOn(label: string) {
    setReview(undefined);
    setTarget(label);
  }
  const modelControls = useRef<ModelControls>(null);
  const sketchControls = useRef<SketchControls>(null);
  const notebookControls = useRef<NotebookControls>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const savedPanels = useRef({ left: true, right: true, dock });
  const focus = !left && !right;
  function toggleFocus() {
    if (focus) {
      setDock(savedPanels.current.dock);
      setLeft(savedPanels.current.left);
      setRight(savedPanels.current.right);
    } else {
      savedPanels.current = { left, right, dock };
      setDock("closed");
      setLeft(false);
      setRight(false);
    }
  }
  const [tab, setTab] = useState("Guide");
  const [mode, setMode] = useState(start3D ? "3D" : "Circuit");
  const [guideSlot, setGuideSlot] = useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState(
    room?.settings.feed?.placement === "guide" && !room.manages
      ? "Help"
      : "Lab",
  );
  const [selected, select] = useState(-1);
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
  const [history, setHistory] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const [kernel, setKernel] = useState({ key: 0, run: false });
  const player = useRef<ReturnType<typeof runProject> | null>(null);
  const audio = useRef<{
    context: AudioContext;
    tone: OscillatorNode;
    gain: GainNode;
  } | null>(null);
  const library = useLessonLibrary();
  const picker = useRef<HTMLDialogElement>(null);
  function openPicker() {
    // Another class member may have published a lab since this tab opened.
    if (library.directory) library.refresh();
    picker.current?.showModal();
  }
  const root = draft.project;
  const surface = root.studio?.open ?? "home";
  const artifact = isArtifact(surface);
  const project = activeProject(root);
  const [vision, setVision] = useState(true);
  const [preference, prefer] = useState<CopilotModel>("default");
  const allowedModels =
    (room && !room.manages && room.settings.copilotModels) || modelKeys;
  const modelKey = allowedModels.includes(preference)
    ? preference
    : allowedModels[0];
  const [attachments, attach] = useState<File[]>([]);
  const [approvedPreview, approvePreview] = useState<Project["studio"]>();
  const creative =
    !room || room.manages || room.settings.tools?.creative !== false;
  const { board, components } = project;
  const notebook = !artifact && board === "notebook";
  const modeling = !artifact && board === "model";
  const sketchOnly = !artifact && board === "sketch";
  const [planning, setPlanning] = useState(false);
  const sketching = sketchOnly || planning;
  const hardware = !artifact && boards[board].pins.length > 0;
  const title = room?.title ?? lesson!.title;
  const steps = room?.settings.steps ?? lesson!.steps;
  const starter = room?.settings.starter ?? lesson!.starter;
  const definitions = paletteDefinitions(
    project,
    room && !room.manages ? activeProject(starter) : undefined,
  );
  const guided = room?.settings.pace === "guided";
  const step = Math.min(
    steps.length - 1,
    guided ? room.settings.step : draft.step,
  );
  const work = { ...draft, step };
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);
  const view = sketching
    ? "Sketch"
    : artifact
      ? surface
      : hardware
        ? mode
        : modeling
          ? "3D"
          : board;
  const together = useTogether({
    lesson: lesson?.id,
    room,
    project: root,
    view,
    replace(next) {
      attach([]);
      stop();
      setLevels([]);
      setOutput("");
      setError(false);
      setInfo("");
      select(-1);
      setHistory([]);
      setFuture([]);
      setTarget("");
      setReview(undefined);
      setTab("Guide");
      setDock("compact");
      setKernel((k) => ({ key: k.key + 1, run: false }));
      setDraft((d) => ({ ...d, project: next }));
      reveal(next);
    },
    remote(next, before, theirs) {
      // Undo is local. Rebase the saved undo states too, dropping a
      // conflicting snapshot instead of reverting another person's edit.
      const rebase = (states: Project[]) =>
        before === theirs
          ? []
          : states
              .map((p) => reconcile(before, p, theirs))
              .filter((p): p is Project => !!p);
      setHistory(rebase);
      setFuture(rebase);
      setDraft((d) => ({ ...d, project: next }));
      if (active) {
        stop();
        setLevels([]);
      }
      if (selected >= activeProject(next).components.length) select(-1);
    },
  });
  const paused = Boolean(
    issue || together.locked || (!room?.manages && room?.settings.paused),
  );
  const ceiling = room?.ceiling ?? "run";
  const chatOpen = ceiling !== "off" && dock !== "closed" && dock !== "compact";
  const showLeft = left && !(chatOpen && hardware && right && !sketching);
  function openCoach(subject?: string) {
    if (subject) focusOn(subject);
    setDock("panel");
  }
  function closeChat() {
    if (chatOpen) setDock("closed");
  }

  const nav = room?.manages
    ? "/educator/courses/" + room.courseSlug + "/labs"
    : room
      ? "/courses/" + room.courseSlug + "/materials"
      : "/";
  useEffect(() => {
    if (lesson && !together.active) {
      try {
        localStorage.setItem(storage(lesson), JSON.stringify(draft));
      } catch {
        const t = setTimeout(() => setSaveError(true), 0);
        return () => clearTimeout(t);
      }
    }
  }, [draft, lesson, together.active]);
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
  function change(
    next: Project,
    replace = false,
    record = true,
    drawing = false,
    whole = false,
  ) {
    next = normalized(next);
    if (paused) return;
    const layoutOnly =
      hardware &&
      languageOf(next) === languageOf(project) &&
      next.code === project.code &&
      next.components.length === components.length &&
      next.components.every(
        (c, i) =>
          c.kind === components[i].kind &&
          c.value === components[i].value &&
          c.definition === components[i].definition,
      ) &&
      next.wires?.length === project.wires?.length &&
      next.wires?.every(
        (w, i) =>
          w.from === project.wires?.[i].from && w.to === project.wires[i].to,
      );
    if (
      (!notebook && !modeling && !layoutOnly && !drawing && !sketchOnly) ||
      replace
    ) {
      stop();
      setLevels([]);
      setTime(0);
      setInfo("");
      setError(false);
      setOutput("");
    }
    if (replace) {
      select(-1);
      setKernel((k) => ({ key: k.key + 1, run: false }));
    }
    if (record) {
      setHistory((h) => [...h.slice(-49), root]);
      setFuture([]);
    }
    setDraft((d) => ({
      ...d,
      project: whole ? next : mergeProject(d.project, next),
    }));
  }
  function travel(forward: boolean) {
    if (paused || sketchControls.current?.cancelGesture()) return;
    const next = (forward ? future : history).at(-1);
    if (!next) return;
    if (forward) {
      setFuture((a) => a.slice(0, -1));
      setHistory((h) => [...h, root]);
    } else {
      setHistory((a) => a.slice(0, -1));
      setFuture((f) => [...f, root]);
    }
    change(next, true, false, false, true);
    if ((next.studio?.open ?? "home") !== surface) reveal(next);
  }
  function reveal(next: Project, kind?: Creation["target"] | "schematic") {
    const p = activeProject(next);
    setPlanning(
      (kind === "sketch" || kind === "refine") &&
        (next.board !== "sketch" || isArtifact(next.studio?.open ?? "home")),
    );
    if (boards[p.board].pins.length) {
      setMode(
        kind === "schematic"
          ? "Schematic"
          : kind === "model" || (!kind && p.model)
            ? "3D"
            : "Circuit",
      );
    }
    setPanel("Lab");
    if (window.innerWidth < 1024) closeChat();
  }
  function switchTo(open: Surface, kind?: Creation["target"] | "schematic") {
    const next = moveTo(root, open);
    if (surface !== open) {
      if (together.locked) setDraft((d) => ({ ...d, project: next }));
      else change(next, true, false, false, true);
    }
    reveal(next, kind);
  }
  function create(op: Creation) {
    const next = createInStudio(root, op);
    change(next, true, true, false, true);
    reveal(next, op.target);
  }
  // Toolbar buttons and keyboard shortcuts share a single project history.
  // Text fields, native editors and dialogs retain their own undo stacks.
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        !(e.metaKey || e.ctrlKey)
      )
        return;
      const el = e.target;
      if (
        document.querySelector("dialog[open]") ||
        (el instanceof Element &&
          el.closest(
            "input, textarea, select, [role=textbox], [contenteditable]:not([contenteditable=false]), .cm-editor, .monaco-editor",
          ))
      )
        return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      travel(key === "y" || e.shiftKey);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  function run(p: Project) {
    if (paused) return;
    stop();
    setError(false);
    setOutput("");
    setLevels([]);
    setTime(0);
    setInfo("");
    if (p.board === "model") {
      setPanel("Lab");
      setActive(true);
      return;
    }
    if (p.board === "notebook") {
      setKernel((k) => ({ key: k.key + 1, run: true }));
      return;
    }
    setPanel("Lab");
    if (boards[p.board].pins.length) {
      const resolved = resolveCircuit(withWiring(p));
      if (resolved.issue) {
        setError(true);
        setOutput(resolved.issue);
        setRight(true);
        return;
      }
      p = { ...p, components: resolved.components };
    }
    if (!p.code.trim()) {
      setError(true);
      setOutput("Enter a program to run.");
      setRight(true);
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
          setRight(true);
          setOutput((log) => log + "\n" + event.text);
          stop();
          break;
      }
    });
  }
  function add(kind: Kind, at?: Point, definition?: PartDefinition) {
    if (paused || components.length >= maxParts) return;
    change(addPart(withWiring(project), kind, at, definition));
    select(components.length);
    setPanel("Lab");
  }
  function input(index: number, value: number) {
    if (paused) return;
    const next = components.map((c, i) => (i === index ? { ...c, value } : c));
    player.current?.inputs(
      resolveCircuit({ ...withWiring(project), components: next }).components,
    );
    setDraft((d) => ({
      ...d,
      project: mergeProject(d.project, { ...project, components: next }),
    }));
  }
  function show(tab: string) {
    closeChat();
    setTab(tab);
    setLeft(true);
    setPanel("Help");
  }
  async function importProject(file: File) {
    try {
      if (file.size > 1000000) throw Error();
      const source = await file.text();
      const candidate = projectSchema.parse(
        file.name.endsWith(".json")
          ? JSON.parse(source)
          : { ...project, code: source, blocks: undefined },
      );
      if (
        candidate.board !==
          (file.name.endsWith(".json") ? root.board : board) ||
        ((artifact || notebook || modeling || sketchOnly) &&
          !file.name.endsWith(".json"))
      )
        throw Error();
      if (
        !window.confirm(
          "Open this project in place of the current one? It stays idle until you run it.",
        )
      )
        return;
      const next = file.name.endsWith(".json")
        ? candidate
        : mergeProject(root, candidate);
      change(next, true, true, false, true);
      reveal(next);
    } catch {
      window.alert(
        "Choose a CommonLab project for this board or language, with up to 24,000 characters of code.",
      );
    }
  }
  function reset() {
    if (
      !window.confirm("Restore the starter project? You can undo this change.")
    )
      return;
    change(starter, true, true, false, true);
    reveal(starter);
    setDraft((d) => ({ ...d, step: 0 }));
  }
  async function applyProposal(proposal: Proposal, level: typeof ceiling) {
    if (paused) throw Error("This lab is paused.");
    // Re-check classroom access immediately before an approved action, including
    // changes to live-session policy that do not increment the lab revision.
    if (room) {
      const current = await classroom<Room>(room.id);
      if (latestDraft.current !== draft)
        throw Error("Your project changed. Ask for a new suggestion.");
      if (
        current.revision !== room.revision ||
        !current.canCoach ||
        current.manages !== room.manages ||
        allowedLevel(level, current.ceiling) !== level
      ) {
        await reload();
        throw Error("Class settings changed. Ask for a new suggestion.");
      }
    }
    const c = proposal.command;
    if (together.active && c?.type === "work")
      throw Error("Leave the shared board to submit your own draft.");
    if (!c) {
      const changedSketch =
        JSON.stringify(proposal.project.sketch) !==
        JSON.stringify(project.sketch);
      if (changedSketch && !sketchOnly) setPlanning(true);
      change(proposal.project, !changedSketch, true, changedSketch, true);
      if (
        hardware &&
        JSON.stringify(proposal.project.model) !== JSON.stringify(project.model)
      )
        setMode("3D");
      setPanel("Lab");
      if (window.innerWidth < 1024) setDock("closed");
      if (proposal.target) reveal(proposal.project, proposal.target);
      if (proposal.run) {
        if (proposal.target === "web" || proposal.target === "game")
          approvePreview(proposal.project.studio);
        else run(activeProject(proposal.project));
      }
      return;
    }
    if (c.type === "class" || c.type === "feedback" || c.type === "work") {
      if (!room) throw Error("Open a classroom to do this.");
      if (c.type === "class" && room.manages)
        await classroom(room.id, {
          type: "configure",
          revision: room.revision,
          settings: classChanges(room.settings, c, root),
        });
      else if (c.type === "feedback" && room.manages && proposal.recipient)
        await classroom(room.id, {
          type: "feedback",
          id: proposal.recipient.id,
          at: proposal.recipient.at,
          text: c.text,
        });
      else if (c.type === "work" && !room.manages)
        await classroom(room.id, {
          type: "work",
          work,
          submit: c.name === "submit",
          output: output.slice(-2000),
        });
      else throw Error("This action requires a different classroom role.");
      await reload();
      return;
    }
    if (c.type === "file") {
      switch (c.name) {
        case "import":
          filePicker.current?.click();
          return;
        case "notebook":
          download("model.ipynb", notebookFile(project.code));
          return;
        case "svg":
        case "png":
        case "sketch":
          return exportSketch(project.sketch ?? [], c.name);
        case "project":
          download("commonlab-project.json", JSON.stringify(root, null, 2));
          return;
        case "code":
          download(
            notebook
              ? boards[board].file
              : languageInfo[languageOf(project)].file,
            project.code,
          );
          return;
        case "parts":
          download("parts.csv", partsCSV(project));
          return;
        default:
          if (!modelControls.current)
            throw Error("Switch to 3D to export this model.");
          return modelControls.current.save(c.name);
      }
    }
    if (c.type === "view") {
      const views = {
        Speech: "audio",
        Music: "music",
        Game: "game",
        "Web page": "web",
        Image: "image",
        Video: "video",
        "Original project": "home",
      } as const;
      if (c.name in views) return switchTo(views[c.name as keyof typeof views]);
      if (
        ["Circuit", "Schematic", "Parts list", "3D", "Code"].includes(c.name) &&
        (artifact || root.device || root.board === "sketch")
      ) {
        const requested = root.device
          ? "circuit"
          : c.name === "3D" &&
              root.board !== "model" &&
              !boards[root.board].pins.length
            ? "model"
            : "home";
        switchTo(
          requested,
          c.name === "3D"
            ? "model"
            : c.name === "Schematic"
              ? "schematic"
              : "circuit",
        );
        if (c.name === "Parts list") setMode(c.name);
        if (c.name === "Code") {
          setRight(true);
          if (root.device || boards[root.board].pins.length) setPanel("Code");
        }
        return;
      }
      if (c.name === "Class" || c.name === "Guide") {
        show(c.name);
        return;
      }
      if (c.name === "Sketch") {
        setPlanning(true);
        setPanel("Lab");
        return;
      }
      setPlanning(false);
      if (c.name === "Code") {
        setRight(true);
        setPanel(hardware ? "Code" : "Lab");
      } else if (c.name === "Focus" || c.name === "Restore") {
        if (focus !== (c.name === "Focus")) toggleFocus();
      } else {
        if (c.name !== "Lab") setMode(c.name);
        setPanel("Lab");
      }
    }
    if (c.type === "camera") {
      if (!modelControls.current) throw Error("Switch to 3D first.");
      modelControls.current.camera(c.name);
    }
    if (c.type === "step") {
      setDraft((d) => ({ ...d, step: c.number - 1 }));
      show("Guide");
    }
    if (c.type === "input") input(c.number - 1, c.value);
    if (c.type === "cell") notebookControls.current?.run(c.number - 1);
    if (c.type === "control") {
      switch (c.name) {
        case "clear":
          setOutput("");
          notebookControls.current?.clear();
          break;
        case "stop":
          stop();
          notebookControls.current?.stop();
          break;
        case "restart":
          setOutput("");
          setKernel((k) => ({ key: k.key + 1, run: false }));
          break;
        case "pause":
        case "resume":
          if (!active || !player.current) throw Error("Run the program first.");
          player.current.pause(c.name === "pause");
          setFrozen(c.name === "pause");
          break;
        case "mute":
        case "unmute":
          if (sound !== (c.name === "unmute")) toggleSound();
          break;
        case "reset":
          change(starter, true, true, false, true);
          reveal(starter);
          setDraft((d) => ({ ...d, step: 0 }));
          break;
        case "undo":
        case "redo":
          if (!(c.name === "undo" ? history : future).length)
            throw Error("Nothing to " + c.name + ".");
          travel(c.name === "redo");
          break;
      }
    }
    if (window.innerWidth < 1024) setDock("closed");
  }
  const tabs = [
    { label: "Guide", icon: BookOpen },
    ...(room ? [{ label: "Class", icon: GraduationCap }] : []),
  ];
  const track = artifact
    ? surfaceLabels[surface]
    : sketchOnly
      ? "Sketching"
      : hardware
        ? "robotics"
        : modeling
          ? "3D design"
          : notebook
            ? "models"
            : "coding";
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
        <button
          onClick={openPicker}
          className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 hover:bg-stone-100"
          aria-label="Choose a lesson"
        >
          <BookOpen size={15} />
          <span className="font-medium">
            {room || library.directory?.lessons.length
              ? "Lessons"
              : "Templates"}
          </span>
          <h1 className="ml-2 hidden max-w-60 truncate text-stone-600 md:block">
            {title}
          </h1>
          <ChevronDown size={15} />
        </button>
        <span className="hidden items-center gap-1.5 rounded-md bg-[#ccf3ec] px-2 py-1 text-xs font-medium sm:flex">
          {sketchOnly ? (
            <PenLine size={14} />
          ) : hardware ? (
            <Cpu size={14} />
          ) : modeling ? (
            <Box size={14} />
          ) : (
            <Code2 size={14} />
          )}
          {artifact
            ? surfaceLabels[surface]
            : board === "javascript" || board === "python"
              ? languageInfo[languageOf(project)].name
              : boards[board].name}
        </span>
        {creative && <StudioMenu root={root} create={create} paused={paused} />}
        <div className="ml-auto flex items-center gap-1">
          {together.controls}
          {(!room || room.manages || room.settings.tools?.files !== false) && (
            <ExportKit
              root={root}
              title={title}
              files={attachments}
              update={attach}
            />
          )}
          <Notes
            key={sketching ? "sketch" : surface + mode}
            root={root}
            paused={paused}
            ask={ceiling === "off" ? undefined : openCoach}
            view={view}
            update={(annotations) =>
              change({ ...root, annotations }, false, true, true, true)
            }
          />
          <div className="hidden items-center gap-1 border-r border-stone-200 pr-2 lg:flex">
            <button
              title={showLeft ? "Collapse sidebar" : "Expand sidebar"}
              aria-label={showLeft ? "Collapse sidebar" : "Expand sidebar"}
              aria-expanded={showLeft}
              onClick={() => {
                if (!showLeft) closeChat();
                setLeft(!showLeft);
              }}
              className="lab-tool"
            >
              {showLeft ? (
                <PanelLeftClose size={16} />
              ) : (
                <PanelLeftOpen size={16} />
              )}
            </button>
            {hardware && !sketching && (
              <button
                className={
                  "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium " +
                  (right ? "bg-stone-100" : "hover:bg-stone-100")
                }
                title={right ? "Collapse code" : "Expand code"}
                aria-label={right ? "Collapse code" : "Expand code"}
                aria-expanded={right}
                onClick={() => setRight(!right)}
              >
                {right ? (
                  <PanelRightClose size={15} />
                ) : (
                  <PanelRightOpen size={15} />
                )}{" "}
                Code
              </button>
            )}
          </div>
          <Guidance
            guide={guideSlot}
            showGuide={() => show("Guide")}
            context={{
              work,
              lesson: lesson?.id,
              room,
              sketching,
              vision,
              modelKey,
              output,
              active,
              error,
            }}
            openChat={() => openCoach()}
          />
          {!sketchOnly && !artifact && !root.studio && (
            <button
              className={
                "lab-tool flex items-center gap-1 " +
                (sketching ? "bg-teal-50 text-teal-900" : "")
              }
              aria-label={sketching ? "Return to project" : "Open sketch"}
              title={
                sketching
                  ? "Return to project"
                  : "Sketch alongside this project"
              }
              aria-pressed={sketching}
              onClick={() => {
                setPlanning(!planning);
                setPanel("Lab");
                if (window.innerWidth < 1024) closeChat();
              }}
            >
              {sketching ? <ArrowLeft size={16} /> : <PenLine size={16} />}
              <span className="hidden xl:inline">
                {sketching ? "Project" : "Sketch"}
              </span>
            </button>
          )}
          {ceiling !== "off" && (
            <button
              aria-label="Copilot"
              title="Copilot"
              aria-expanded={chatOpen}
              className={
                "flex shrink-0 items-center gap-1.5 rounded-full p-1.5 text-xs font-medium sm:pr-2.5 " +
                (chatOpen ? "bg-slate-100" : "hover:bg-stone-100")
              }
              onClick={() => (chatOpen ? closeChat() : openCoach())}
            >
              <CopilotAvatar size="message" />
              <span className="hidden sm:inline">Copilot</span>
            </button>
          )}
          {room && !room.manages && (
            <Button size="sm" icon={Save} onClick={() => show("Class")}>
              My work
            </Button>
          )}
          <button
            className="lab-tool"
            title="Undo (⌘/Ctrl Z)"
            aria-keyshortcuts="Meta+Z Control+Z"
            aria-label="Undo last change"
            disabled={paused || !history.length}
            onClick={() => travel(false)}
          >
            <Undo2 size={16} />
          </button>
          <button
            className="lab-tool"
            aria-label="Redo"
            title="Redo (⌘/Ctrl Shift Z or Ctrl Y)"
            aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y"
            disabled={paused || !future.length}
            onClick={() => travel(true)}
          >
            <Redo2 size={16} />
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
          {active && usesAVR(project) && !loading && (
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
          {!artifact && !notebook && !sketchOnly && (!planning || active) && (
            <button
              disabled={
                paused ||
                Boolean(modeling && !active && !project.model?.items.length)
              }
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
              {active ? "Stop" : modeling ? "Preview" : "Run"}
            </button>
          )}
        </div>
      </header>
      {together.notice && (
        <p className="bg-amber-50 px-4 py-1.5 text-center text-xs" role="alert">
          {together.notice} Open Work together for options.
        </p>
      )}
      {root.studio && (
        <StudioTabs
          root={root}
          paused={paused && !together.locked}
          go={switchTo}
          sketching={sketching}
          mode={mode}
        />
      )}
      {(paused || room?.settings.paused) && (
        <p role="alert" className="bg-amber-100 px-4 py-2 text-center text-xs">
          {issue ||
            (together.locked
              ? "Shared board · viewing only"
              : "Class paused by educator. Learners can review the current step.")}
        </p>
      )}
      <div className="flex border-b border-stone-200 bg-white p-1 lg:hidden">
        {["Help", "Lab", ...(hardware && !sketching ? ["Code"] : [])].map(
          (p) => (
            <button
              key={p}
              onClick={() => {
                closeChat();
                setPanel(p);
              }}
              className={
                "flex-1 rounded-lg px-2 py-1 text-sm " +
                (!chatOpen && p === panel ? "bg-stone-900 text-white" : "")
              }
            >
              {p === "Help"
                ? hardware
                  ? "Guide & parts"
                  : "Guide"
                : p === "Lab"
                  ? sketching
                    ? "Sketch"
                    : artifact
                      ? surfaceLabels[surface]
                      : hardware
                        ? mode === "3D"
                          ? "3D model"
                          : "Circuit"
                        : modeling
                          ? "3D studio"
                          : notebook
                            ? "Notebook"
                            : "Code"
                  : p}
            </button>
          ),
        )}
      </div>
      {error && (
        <div
          className="bg-red-50 p-2 text-xs text-red-700 lg:hidden"
          onClick={() => {
            closeChat();
            if (hardware) setPanel("Code");
          }}
        >
          {output.slice(0, 150)}
        </div>
      )}
      <div
        className={
          "lab-workspace flex min-h-0 flex-1" +
          (chatOpen ? " lab-chat-open" : "") +
          (hardware && right && !sketching ? " lab-with-code" : "")
        }
      >
        <aside
          className={
            (panel === "Help" ? "flex" : "hidden") +
            " w-full shrink-0 flex-col border-r border-stone-200 bg-white lg:w-[248px] xl:w-[272px] " +
            (showLeft ? "lg:flex" : "lg:hidden")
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
                onClick={() => {
                  if (tab === label && window.innerWidth >= 1024)
                    setLeft(false);
                  else show(label);
                }}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div hidden={tab !== "Guide"}>
              <div ref={setGuideSlot} className="min-w-0 empty:hidden" />
              <details open>
                <summary className="mb-2 cursor-pointer text-[11px] font-semibold tracking-wide text-teal-700 uppercase">
                  {room
                    ? guided
                      ? "Educator guided"
                      : "Class practice"
                    : "Practice template"}{" "}
                  · {track}
                </summary>
                <h2 className="text-lg leading-6 font-semibold tracking-tight">
                  {title}
                </h2>
                {room && (
                  <p className="mt-1 text-xs leading-5 text-teal-800">
                    Owner · {room.ownerName}
                    {room.ownedByMe ? " (you)" : ""}{" "}
                    <span className="block text-stone-500">
                      {room.courseTitle}
                    </span>
                  </p>
                )}
                <p className="mt-1 text-[13px] leading-5 text-stone-600 whitespace-pre-wrap">
                  {room?.instructions || lesson?.goal}
                </p>
                {lesson && library.directory && (
                  <CreateLesson
                    courses={library.directory.courses}
                    lesson={lesson}
                    project={root}
                  />
                )}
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
                          onClick={() => (room ? show("Class") : openPicker())}
                        >
                          {room ? "Visit class" : "More templates"} →
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {ceiling !== "off" && (
                  <button
                    className="mt-3 flex w-full items-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-stone-50"
                    onClick={() => openCoach()}
                  >
                    <CopilotAvatar size="message" />
                    Learn with the copilot
                  </button>
                )}
              </details>
              {hardware && !sketching && mode === "3D" && (
                <button
                  className="mt-4 flex items-center gap-2 border-t border-stone-200 pt-3 text-xs font-medium text-teal-800"
                  onClick={() => {
                    setMode("Circuit");
                    setPanel("Lab");
                  }}
                >
                  <Cpu size={15} />
                  Edit circuit and parts
                </button>
              )}
              {hardware && !sketching && mode !== "3D" && (
                <details open className="mt-4 border-t border-stone-200 pt-3">
                  <summary className="mb-2 cursor-pointer text-[13px] font-semibold">
                    Components{" "}
                    <span className="float-right text-xs font-normal text-stone-500">
                      {components.length} / {maxParts}
                    </span>
                  </summary>
                  <fieldset disabled={paused}>
                    <Palette
                      project={project}
                      add={add}
                      definitions={definitions}
                      change={change}
                      editable={!room || room.manages}
                      classroom={!!room}
                    />
                  </fieldset>
                </details>
              )}
              <details className="mt-4 text-xs leading-5 text-stone-600">
                <summary className="cursor-pointer font-semibold">
                  How this lab works
                </summary>
                <p className="mt-2">
                  {sketching
                    ? "Drag to draw. Select a shape to edit text or resize it. Drag an arrow between shapes to connect them. Hold Space to pan, scroll to pan, pinch to zoom, or use the zoom buttons."
                    : artifact
                      ? "Your game, website and storyboard share the sketch and 3D parts in this project. Switch views above to update your artwork. Play or preview again to see your changes."
                      : modeling
                        ? "Select a shape on the grid or in the shape list. Drag a handle to move, rotate or resize. Turn on snapping for 1 mm movement and 15° rotations. Use Preview to try motion with sample signals. Save the editable model to bring it into a circuit."
                        : hardware
                          ? "Drag a part onto the canvas. Click two terminals to connect, or drag between them. Click empty space while drawing to place a bend. Select a wire to move its ends or change its color. Escape cancels. Use the wheel to zoom. Only digital signals and supported sensor inputs are simulated. "
                          : ""}
                  {modeling || sketching || artifact
                    ? null
                    : notebook
                      ? "Use MicroPython and ulab for numerical arrays."
                      : languageHelp(project)}
                </p>
                {!artifact && !modeling && !sketching && (
                  <a
                    className="underline"
                    href="/code-runtime/licenses.txt"
                    target="_blank"
                    rel="noopener"
                  >
                    Runtime credits
                  </a>
                )}
              </details>
              <button
                className="mt-3 text-xs text-stone-500 underline"
                onClick={() =>
                  download(
                    "commonlab-project.json",
                    JSON.stringify(root, null, 2),
                  )
                }
              >
                Export project
              </button>
              <label className="ml-3 cursor-pointer text-xs text-stone-500 underline">
                Import project
                <input
                  className="sr-only"
                  ref={filePicker}
                  type="file"
                  disabled={paused}
                  accept={
                    artifact || notebook || modeling || sketchOnly
                      ? ".json"
                      : ".json,." +
                        languageInfo[languageOf(project)].file.split(".").pop()
                  }
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void importProject(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {room && tab === "Class" && together.active && !room.manages && (
              <p className="text-sm text-stone-600">
                Your own work is separate. Open Work together and leave the
                board to save or submit your personal draft.
              </p>
            )}
            {room && tab === "Class" && (!together.active || room.manages) && (
              <Classroom
                room={room}
                work={work}
                output={output}
                reload={reload}
                askReview={
                  ceiling === "off"
                    ? undefined
                    : ({ id, at, name }) => {
                        setReview({ id, at, name });
                        setTarget("Submission · " + name);
                        setDock("panel");
                      }
                }
                note={(note) => setDraft((d) => ({ ...d, note }))}
                load={(p) => {
                  if (together.active) {
                    window.alert(
                      "Leave the shared board before opening a private submission.",
                    );
                    return;
                  }
                  change(p, true, true, false, true);
                  reveal(p);
                  setPanel("Lab");
                }}
              />
            )}
          </div>
        </aside>
        {artifact && !sketching && (
          <section
            className={
              (panel === "Lab" ? "flex" : "hidden") +
              " min-h-0 min-w-0 flex-1 lg:flex"
            }
          >
            <StudioArtifact
              addFile={(file) => attach((list) => [...list, file])}
              key={surface}
              approved={approvedPreview === root.studio}
              consume={() => approvePreview(undefined)}
              root={root}
              kind={surface}
              room={room}
              paused={paused}
              update={(studio, record = true) =>
                change({ ...root, studio }, false, record, true, true)
              }
              ask={ceiling === "off" ? undefined : openCoach}
            />
          </section>
        )}
        {sketching && (
          <section
            className={
              (panel === "Lab" ? "block" : "hidden") +
              " min-h-0 min-w-0 flex-1 lg:block"
            }
          >
            <SketchBoard
              ref={sketchControls}
              shared={together.active}
              paused={paused}
              items={project.sketch ?? emptySketch}
              change={(sketch) =>
                change({ ...project, sketch }, false, true, true)
              }
              ask={ceiling === "off" ? undefined : openCoach}
            />
          </section>
        )}
        {hardware && !sketching && (
          <fieldset
            disabled={paused}
            className={
              (panel === "Lab" ? "block" : "hidden") +
              " min-w-0 flex-1 lg:block"
            }
          >
            <Circuit
              key={kernel.key}
              add={add}
              definitions={definitions}
              active={active}
              paused={paused}
              focus={focus}
              toggleFocus={toggleFocus}
              controls={modelControls}
              mode={mode}
              setMode={setMode}
              frozen={frozen}
              ask={ceiling === "off" ? undefined : openCoach}
              project={project}
              values={levels}
              change={change}
              select={select}
              selected={selected}
              input={input}
            />
          </fieldset>
        )}
        <div className="lab-tools">
          {!sketchOnly && !artifact && (
            <div style={{ display: sketching ? "none" : "contents" }}>
              {modeling ? (
                <fieldset
                  disabled={paused}
                  className={
                    (panel === "Lab" ? "block" : "hidden") +
                    " min-w-0 min-h-0 flex-1 lg:block"
                  }
                >
                  <ModelStudio
                    controls={modelControls}
                    project={project}
                    change={change}
                    values={levels}
                    active={active}
                    frozen={frozen}
                    paused={paused}
                    ask={ceiling === "off" ? undefined : openCoach}
                  />
                </fieldset>
              ) : notebook ? (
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
                    controls={notebookControls}
                    ask={ceiling === "off" ? undefined : openCoach}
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
                    " lab-edit min-h-0 min-w-0 flex-col bg-[#18212a] " +
                    (hardware
                      ? "w-full lg:w-[32%] lg:min-w-[330px] " +
                        (right ? "lg:flex" : "lg:hidden")
                      : "flex-1 lg:flex")
                  }
                >
                  <Editor
                    project={project}
                    starter={activeProject(starter)}
                    disabled={paused}
                    change={change}
                    ask={ceiling === "off" ? undefined : openCoach}
                  />
                  <Monitor
                    output={output}
                    error={error}
                    serial={hardware}
                    ask={ceiling === "off" ? undefined : openCoach}
                    clear={() => setOutput("")}
                  />
                </fieldset>
              )}
            </div>
          )}
          {ceiling !== "off" && (
            <Coach
              key={together.status?.key ?? "personal"}
              id={room?.id}
              lesson={lesson?.id}
              title={title}
              modelKey={modelKey}
              setModelKey={prefer}
              allowedModels={allowedModels}
              sketching={sketching}
              vision={vision}
              setVision={setVision}
              simulator={{ active, time, values: levels }}
              design={!sketching && (modeling || (hardware && mode === "3D"))}
              work={work}
              output={output}
              ceiling={ceiling}
              paused={paused}
              dock={dock}
              setDock={setDock}
              target={target}
              focusOn={focusOn}
              room={room}
              review={review}
              apply={applyProposal}
            />
          )}
        </div>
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
              ? usesAVR(project)
                ? "Loading AVR GCC · compiling…"
                : "Starting…"
              : sketching
                ? "Sketch · " + (project.sketch?.length ?? 0) + " objects"
                : artifact
                  ? surfaceLabels[surface]
                  : modeling
                    ? active
                      ? "Preview · sample signals"
                      : "3D studio · mm"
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
        {together.status ? (
          <span className="ml-auto">
            Shared board ·{" "}
            {together.status.state === "live"
              ? "In sync"
              : together.status.state}
          </span>
        ) : lesson ? (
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
          <h2 className="text-xl font-semibold">Lessons &amp; templates</h2>
          <button
            aria-label="Close lessons"
            onClick={() => picker.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <CourseLessons
          library={library}
          currentId={room?.id}
          returnTo={room ? "/labs/" + room.id : "/labs?lesson=" + lesson!.id}
          close={() => picker.current?.close()}
        />
        <h3 className="mt-5 font-semibold">Practice templates</h3>
        <p className="mt-1 text-sm text-stone-500">
          Built by CommonLab for self-guided practice. Your edits stay in this
          browser.
        </p>
        {[
          "Robotics",
          "3D design",
          "Model notebooks",
          "Code playgrounds",
          "Sketches & diagrams",
          "Creative projects",
        ].map((group, i) => (
          <section key={group} className="mt-5">
            <h3 className="mb-2 text-sm font-semibold">{group}</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {lessons
                .filter(
                  (item) =>
                    (item.starter.studio
                      ? 5
                      : boards[item.starter.board].pins.length
                        ? 0
                        : item.starter.board === "model"
                          ? 1
                          : item.starter.board === "notebook"
                            ? 2
                            : item.starter.board === "sketch"
                              ? 4
                              : 3) === i,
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
