"use client";
import { commonsRequest } from "../commons-connection";
import type { CopilotModel } from "@/lib/code-lab/copilot-models";
import { workspaceView } from "./visual-context";
import { canSee } from "@/lib/code-lab/vision";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { ArrowUp, Volume2, VolumeX, Square, Play } from "lucide-react";
import type {
  CourseAgentViewContext,
  CourseAgentConfig,
} from "@/types/course-agent";
import { defaultCourseAgents } from "@/lib/course-agent-defaults";
import { tutorInterval } from "@/lib/code-lab/guidance";
import type { Work, Room } from "@/lib/code-lab/project";
import { CopilotAvatar } from "@/components/copilot/copilot-chrome";

export type TutorContext = {
  work: Work;
  lesson?: string;
  room?: Room;
  output: string;
  sketching: boolean;
  vision?: boolean;
  modelKey?: CopilotModel;
  active: boolean;
  error: boolean;
};
export type CourseTutor = {
  courseSlug: string;
  agents?: CourseAgentConfig[];
  context: CourseAgentViewContext;
  step: number;
};
type Turn = { role: "user" | "assistant"; content: string };
const maxCheckins = 12;
export function LiveTutor({
  context,
  course,
  openChat,
}: {
  context?: TutorContext;
  course?: CourseTutor;
  openChat?: () => void;
}) {
  const { status } = useSession();
  const { work, room, lesson, output, sketching, active, error } =
    context ?? {};
  const agent = (
    course?.agents?.length ? course.agents : defaultCourseAgents
  ).find(
    (a) => a.enabled && (a.audience === "learners" || a.audience === "both"),
  );
  const currentView = course ? JSON.stringify(course.context) : undefined;
  const [running, start] = useState(false),
    [busy, think] = useState(false);
  const [issue, report] = useState(""),
    [text, write] = useState(""),
    [reply, say] = useState("");
  const [spoken, read] = useState(false);
  const request = useRef<AbortController | null>(null),
    timer = useRef<number | undefined>(undefined);
  const last = useRef(0),
    count = useRef(0),
    history = useRef<Turn[]>([]);
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  const sendNext = useRef<() => void>(() => {});
  const disabled = !!(
    (course && !agent) ||
    (room &&
      (!room.canCoach ||
        room.ceiling === "off" ||
        room.settings.feed?.mode !== "tutor"))
  );
  function silence() {
    if (speech.current && "speechSynthesis" in window)
      window.speechSynthesis.cancel();
    speech.current = null;
  }
  function speak(message: string) {
    silence();
    if (!message || !("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(
      message.replace(/[`#*]/g, ""),
    );
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => v.localService && v.lang.startsWith("en"));
    if (voice) utterance.voice = voice;
    speech.current = utterance;
    window.speechSynthesis.speak(utterance);
  }
  const stop = useCallback(() => {
    start(false);
    think(false);
    clearTimeout(timer.current);
    request.current?.abort();
    request.current = null;
    silence();
  }, []);
  useEffect(() => {
    function hide() {
      if (document.hidden) stop();
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      clearTimeout(timer.current);
      request.current?.abort();
      silence();
    };
  }, [stop]);
  async function send(question?: string) {
    if (
      disabled ||
      request.current ||
      status !== "authenticated" ||
      document.hidden
    )
      return;
    clearTimeout(timer.current);
    const controller = new AbortController();
    request.current = controller;
    const message =
      question ||
      (course
        ? "Give one short, spoken hint about the current lesson step. Ask one useful question. Keep it under 55 words."
        : "Check the current project and most recent run against my step. What is one useful next thing to try?");
    think(true);
    report("");
    last.current = Date.now();
    if (!question) count.current++;
    try {
      const response = await commonsRequest(
        course ? "/api/course-agents/chat" : "/api/code-lab/coach",
        {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            course
              ? {
                  courseSlug: course.courseSlug,
                  role: "learner",
                  agentId: agent?.id,
                  context: course.context,
                  message,
                  messages: [
                    ...history.current.slice(-4),
                    { role: "user", content: message },
                  ],
                }
              : {
                  id: room?.id,
                  lesson,
                  work: { ...work, note: "" },
                  sketching,
                  tutoring: true,
                  modelKey: context?.modelKey,
                  visual:
                    context?.vision && canSee(room)
                      ? await workspaceView(work?.project.sketch)
                      : undefined,
                  level: "hint",
                  message,
                  history: history.current.slice(-4),
                  output: (output ?? "").slice(-1500),
                },
          ),
        },
      );
      const data = await response.json();
      if (request.current !== controller) return;
      if (!response.ok || !data.reply)
        throw Error(data.error || "No hint available. Try again.");
      const answer = String(data.reply).slice(0, 1200);
      say(answer);
      history.current = [
        ...history.current.slice(-2),
        { role: "user", content: message },
        { role: "assistant", content: answer },
      ];
      if (question) write("");
      if (spoken) speak(answer);
      if (count.current >= maxCheckins) start(false);
    } catch (e) {
      if (controller.signal.aborted) return;
      report(e instanceof Error ? e.message : "Tutor unavailable.");
      start(false);
    } finally {
      if (request.current === controller) {
        think(false);
        request.current = null;
      }
    }
  }
  const completedOutput = active ? undefined : output;
  // Debounce actual edits. Continuous serial output must not create a request loop.
  useEffect(() => {
    sendNext.current = () => void send();
  });
  useEffect(() => {
    if (!running || disabled || status !== "authenticated") return;
    const delay = last.current
      ? Math.max(2400, last.current + tutorInterval - Date.now())
      : 400;
    timer.current = window.setTimeout(() => sendNext.current(), delay);
    return () => clearTimeout(timer.current);
  }, [
    running,
    work?.project,
    work?.step,
    currentView,
    completedOutput,
    active,
    error,
    sketching,
    disabled,
    status,
  ]);
  if (disabled)
    return <p className="p-4 text-xs">Live hints are off for this class.</p>;
  if (status !== "authenticated")
    return (
      <div className="space-y-3 p-4 text-xs">
        <p className="leading-5">
          Sign in to get guidance as you work. The tutor can read the current
          project, lesson step and output when you opt in.
        </p>
        <a
          className="media-primary"
          href={
            "/auth/signin?callbackUrl=" +
            encodeURIComponent(
              course
                ? window.location.pathname + window.location.search
                : room
                  ? "/labs/" + room.id
                  : "/labs?lesson=" + lesson,
            )
          }
        >
          Sign in with Commons
        </a>
      </div>
    );
  return (
    <div className="space-y-3 p-3 text-xs">
      <div className="flex items-center gap-2">
        <CopilotAvatar size="message" />
        <div className="mr-auto font-medium" role="status">
          {busy
            ? "Preparing a hint…"
            : running
              ? "Following your changes"
              : "Live tutor"}{" "}
          · Step {(work?.step ?? course?.step ?? 0) + 1}
        </div>
        {"speechSynthesis" in window && (
          <button
            className="media-toggle"
            title="Read hints aloud"
            aria-label="Read hints aloud"
            aria-pressed={spoken}
            onClick={() => {
              if (spoken) silence();
              else speak(reply);
              read(!spoken);
            }}
          >
            {spoken ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        )}
      </div>
      <div
        aria-live="polite"
        className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#f1f6f5] p-3 text-[13px] leading-5 text-teal-950"
      >
        {reply ||
          (course
            ? "Ask for a hint about this lesson, or start guidance to follow your current activity. Your camera and microphone stay off."
            : "Get a short hint as you work. The tutor reads your project, current step and recent output. Your camera, microphone and screen stay off.")}
      </div>
      {issue && (
        <p role="alert" className="text-amber-800">
          {issue}
        </p>
      )}
      <form
        className="flex items-center gap-1 rounded-xl border border-stone-200 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void send(text.trim());
        }}
      >
        <input
          placeholder="Ask about this step"
          aria-label="Question for live tutor"
          className="min-w-0 flex-1 bg-transparent px-2 text-[13px] outline-none"
          maxLength={1000}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
        <button
          className="rounded-lg bg-slate-900 p-2 text-white disabled:opacity-30"
          aria-label="Ask live tutor"
          disabled={busy || !text.trim()}
        >
          <ArrowUp size={14} />
        </button>
      </form>
      <div className="flex items-center justify-between gap-2">
        {running || busy ? (
          <button className="media-primary" onClick={stop}>
            <Square size={12} /> Stop guidance
          </button>
        ) : (
          <button
            className="media-primary"
            onClick={() => {
              last.current = 0;
              count.current = 0;
              start(true);
            }}
          >
            <Play size={13} /> Start guidance
          </button>
        )}
        {openChat && (
          <button
            className="font-medium text-teal-800 hover:underline"
            onClick={openChat}
          >
            Open copilot ↗
          </button>
        )}
      </div>
      <p className="text-[11px] leading-4 text-stone-500">
        {running
          ? "Following edits and runs. Hiding this tab stops guidance."
          : "Start to share changes with Commons."}{" "}
        Up to 12 automatic hints per session, at least 20 seconds apart.
      </p>
    </div>
  );
}
