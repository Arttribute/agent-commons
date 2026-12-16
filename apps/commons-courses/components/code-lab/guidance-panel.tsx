"use client";
import { createPortal } from "react-dom";
import {
  useLayoutEffect,
  useEffect,
  useState,
  useRef,
  type PointerEvent,
} from "react";
import {
  BookOpen,
  PictureInPicture2,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Minus,
  X,
  Video,
  AudioLines,
  Radio,
  MoveDiagonal2,
} from "lucide-react";
import {
  videoSource,
  isCall,
  feedLabels,
  type Feed,
} from "@/lib/code-lab/guidance";
import { LiveTutor, type TutorContext, type CourseTutor } from "./live-tutor";
import { LiveHelp } from "./live-help";
import "./guidance.css";

type Position = { left: number; top: number; width: number };

const storage = "commonlab:guide-window:v1";
function clamp(p: Position, h: number): Position {
  const width = Math.min(
    window.innerWidth - 16,
    Math.max(272, Math.min(900, p.width)),
  );
  return {
    width,
    left: Math.max(8, Math.min(window.innerWidth - width - 8, p.left)),
    top: Math.max(8, Math.min(window.innerHeight - h - 8, p.top)),
  };
}
function lastPosition(courseLesson: boolean, studio: boolean) {
  const width = window.innerWidth < 600 ? 272 : 348;
  const fallback = {
    left: window.innerWidth - width - 16,
    top: courseLesson
      ? 136
      : window.innerWidth < 600
        ? 104
        : studio
          ? window.innerHeight - 352
          : 74,
    width,
  };
  try {
    const p = JSON.parse(localStorage.getItem(storage) || "null");
    if (p && [p.top, p.left, p.width].every(Number.isFinite))
      return clamp(p, 350);
  } catch {}
  return clamp(fallback, 350);
}
function LessonVideo({ url }: { url: string }) {
  const source = videoSource(url);
  const [failed, setFailed] = useState(false);
  if (!source || failed)
    return (
      <p className="p-4 text-xs" role="status">
        The feed is unavailable. Ask your educator to check the link.
      </p>
    );
  return source.type === "embed" ? (
    <iframe
      className="aspect-video w-full border-0 bg-black"
      title="Lesson video"
      src={source.url}
      allowFullScreen
      allow="fullscreen; picture-in-picture; encrypted-media"
      referrerPolicy="strict-origin-when-cross-origin"
    />
  ) : (
    <video
      className="aspect-video w-full bg-black object-contain"
      aria-label="Lesson video"
      controls
      preload="metadata"
      playsInline
      src={source.url}
      onError={() => setFailed(true)}
    />
  );
}

export function Guidance({
  context,
  guide,
  showGuide,
  openChat,
  course,
  feed: configured,
}: {
  guide: HTMLDivElement | null;
  showGuide?: () => void;
  context?: TutorContext;
  openChat?: () => void;
  course?: CourseTutor;
  feed?: Feed;
}) {
  const room = context?.room;
  // The learner can open or close a feed. The lesson owns its source.
  const feed = room
    ? room.settings.feed
    : context
      ? { mode: "tutor" as const }
      : configured;
  if (
    !feed ||
    feed.mode === "off" ||
    (feed.mode === "tutor" && room && !room.canCoach)
  )
    return null;
  if (isCall(feed) && (!room || room.settings.paused)) return null;
  return (
    <FloatingFeed
      context={context}
      guide={guide}
      showGuide={showGuide}
      course={course}
      feed={feed}
      openChat={openChat}
    />
  );
}

function FloatingFeed({
  context,
  guide,
  showGuide,
  openChat,
  course,
  feed,
}: {
  guide: HTMLDivElement | null;
  showGuide?: () => void;
  context?: TutorContext;
  openChat?: () => void;
  course?: CourseTutor;
  feed: Feed;
}) {
  const room = context?.room;
  // Start assigned lessons ready to view. Polling must never undo a dismissal.
  const assigned = !!course || (!!room && !room.manages);
  const [open, setOpen] = useState(assigned);
  const courseLesson = course?.context.page === "course.learn";

  const [big, expand] = useState(false),
    [mini, collapse] = useState(false);
  const [position, place] = useState<Position>(() =>
    assigned && typeof window !== "undefined"
      ? lastPosition(courseLesson, !!room)
      : { left: 16, top: 68, width: 348 },
  );
  const [choice, choose] = useState<Feed["placement"]>();
  const inGuide = (choice ?? feed.placement) === "guide" && !!guide && !big;
  // Keep the same media and peer connection alive when the learner moves it.
  const [host] = useState(() =>
    typeof document === "undefined" ? null : document.createElement("div"),
  );
  useLayoutEffect(() => {
    if (!host || !open) return;
    const destination = inGuide && guide ? guide : document.body;
    if (host.parentNode === destination) return;
    if (
      host.isConnected &&
      destination.isConnected &&
      "moveBefore" in destination &&
      typeof destination.moveBefore === "function"
    ) {
      destination.moveBefore(host, null);
    } else {
      const playing = [...host.querySelectorAll("video")].filter(
        (v) => !v.paused,
      );
      destination.appendChild(host);
      for (const v of playing) void v.play().catch(() => {});
    }
  }, [host, inGuide, guide, open]);
  useLayoutEffect(() => () => host?.remove(), [host, open]);
  function revealGuide() {
    showGuide?.();
    requestAnimationFrame(() => guide?.scrollIntoView({ block: "nearest" }));
  }
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    initial: Position;
    resize: boolean;
  } | null>(null);
  const canCall = isCall(feed);
  const requests = canCall ? room?.calls?.length : 0;
  const label = feedLabels[feed.mode];
  const Icon =
    feed.mode === "tutor" ? AudioLines : feed.mode === "live" ? Radio : Video;
  function launch() {
    place(lastPosition(courseLesson, !!room));
    collapse(false);
    expand(false);
    setOpen(true);
    if (inGuide) revealGuide();
  }
  function close() {
    setOpen(false);
    gesture.current = null;
  }
  useEffect(() => {
    const el = ref.current;
    if (!open || !el || big || inGuide) return;
    function fit() {
      place((p) => {
        const next = clamp(p, el!.offsetHeight);
        return next.top === p.top &&
          next.left === p.left &&
          p.width === next.width
          ? p
          : next;
      });
    }
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [open, big, inGuide]);
  useEffect(() => {
    if (!open || big || mini || inGuide) return;
    const id = setTimeout(() => {
      try {
        localStorage.setItem(storage, JSON.stringify(position));
      } catch {}
    }, 250);
    return () => clearTimeout(id);
  }, [open, position, big, mini, inGuide]);
  function down(e: PointerEvent<HTMLButtonElement>, resize = false) {
    if (big || e.button !== 0) return;
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      initial: position,
      resize,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y;
    place(
      clamp(
        g.resize
          ? { ...g.initial, width: g.initial.width + dx }
          : {
              ...g.initial,
              left: g.initial.left + dx,
              top: g.initial.top + dy,
            },
        ref.current!.offsetHeight,
      ),
    );
  }
  function release() {
    gesture.current = null;
  }
  function toggle() {
    expand(!big);
    collapse(false);
  }
  return (
    <>
      <button
        aria-label={
          (open ? "Hide " : "Open ") +
          (feed.mode === "tutor" ? label : label.toLowerCase())
        }
        title={label}
        type="button"
        className={
          context
            ? "lab-tool relative flex items-center gap-1"
            : "flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs hover:bg-muted"
        }
        aria-expanded={open}
        onClick={() =>
          !open
            ? launch()
            : inGuide && !guide?.offsetWidth
              ? revealGuide()
              : close()
        }
      >
        <Icon size={17} />
        <span className={context ? "hidden xl:inline" : "hidden sm:inline"}>
          {label}
        </span>
        {!!requests && (
          <span className="absolute -right-1 -top-1 rounded-full bg-teal-700 px-1 text-[10px] text-white">
            {requests}
          </span>
        )}
      </button>
      {open &&
        host &&
        createPortal(
          <div
            role="region"
            aria-label={
              inGuide ? "Lesson panel in guide" : "Floating lesson panel"
            }
            className={
              "media-window" +
              (big ? " media-expanded" : inGuide ? " media-inline" : "")
            }
            ref={ref}
            style={big || inGuide ? undefined : position}
          >
            <div className="flex shrink-0 items-center gap-1 border-b border-stone-100 p-1.5 text-xs">
              {inGuide ? (
                <span
                  title={label}
                  className="min-w-0 flex-1 truncate pl-1 font-medium"
                >
                  {label}
                </span>
              ) : (
                <button
                  className="media-handle"
                  aria-label="Move lesson panel"
                  title="Drag or use the arrow keys to move"
                  onPointerDown={(e) => down(e)}
                  onPointerMove={move}
                  onLostPointerCapture={release}
                  onDoubleClick={toggle}
                  onKeyDown={(e) => {
                    if (!e.key.startsWith("Arrow") || big) return;
                    e.preventDefault();
                    const d = e.shiftKey ? 64 : 12;
                    place(
                      clamp(
                        {
                          ...position,
                          left:
                            position.left +
                            (e.key === "ArrowLeft"
                              ? -d
                              : e.key === "ArrowRight"
                                ? d
                                : 0),
                          top:
                            position.top +
                            (e.key === "ArrowUp"
                              ? -d
                              : e.key === "ArrowDown"
                                ? d
                                : 0),
                        },
                        ref.current!.offsetHeight,
                      ),
                    );
                  }}
                >
                  <GripHorizontal size={16} />
                  {label}
                </button>
              )}
              {guide && !big && (
                <button
                  type="button"
                  className="media-icon"
                  title={inGuide ? "Float over workspace" : "Move into guide"}
                  aria-label={
                    inGuide ? "Float over workspace" : "Move into guide"
                  }
                  onClick={() => {
                    choose(inGuide ? "floating" : "guide");
                    collapse(false);
                    if (!inGuide) revealGuide();
                  }}
                >
                  {inGuide ? (
                    <PictureInPicture2 size={15} />
                  ) : (
                    <BookOpen size={15} />
                  )}
                </button>
              )}
              <button
                aria-label={
                  mini ? "Restore lesson panel" : "Minimize lesson panel"
                }
                className="media-icon"
                onClick={() => {
                  collapse(!mini);
                  expand(false);
                }}
              >
                {mini ? <Minimize2 size={14} /> : <Minus size={15} />}
              </button>
              <button
                className="media-icon"
                aria-label={big ? "Shrink lesson panel" : "Expand lesson panel"}
                onClick={toggle}
              >
                {big ? <Minimize2 size={15} /> : <Maximize2 size={14} />}
              </button>
              <button
                className="media-icon"
                aria-label="Close lesson panel"
                onClick={close}
              >
                <X size={16} />
              </button>
            </div>
            <div className={mini ? "hidden" : "min-h-0 overflow-auto"}>
              {feed.url ? (
                <LessonVideo key={feed.url} url={feed.url} />
              ) : canCall && room ? (
                <LiveHelp room={room} />
              ) : !mini && feed.mode === "tutor" ? (
                <LiveTutor
                  key={String(room?.revision)}
                  context={context}
                  course={course}
                  openChat={
                    openChat
                      ? () => {
                          close();
                          openChat();
                        }
                      : undefined
                  }
                />
              ) : null}
            </div>
            {mini && canCall && (
              <button
                className="bg-red-50 py-1 text-[11px] text-red-800"
                onClick={close}
              >
                Close and end live help
              </button>
            )}
            {!big && !mini && !inGuide && (
              <button
                aria-label="Resize lesson panel"
                className="media-resize"
                onPointerDown={(e) => down(e, true)}
                onPointerMove={move}
                onLostPointerCapture={release}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    e.preventDefault();
                    place(
                      clamp(
                        {
                          ...position,
                          width:
                            position.width +
                            (e.key === "ArrowRight" ? 24 : -24),
                        },
                        ref.current!.offsetHeight,
                      ),
                    );
                  }
                }}
              >
                <MoveDiagonal2 size={12} />
              </button>
            )}
          </div>,
          host,
        )}
    </>
  );
}
