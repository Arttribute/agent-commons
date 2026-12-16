import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Copy,
  Download,
  Film,
  Play,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import type { Shot } from "@/lib/code-lab/studio-schema";
import type { Sketch } from "@/lib/code-lab/sketch";
import { sketchImage } from "./sketch-art";
import { downloadBlob, LibraryLink, upload } from "./creative-cloud";

const blank: Shot = { caption: "", seconds: 3 };
function render(
  canvas: HTMLCanvasElement,
  frame: Shot,
  asset?: HTMLVideoElement | HTMLImageElement,
) {
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width,
    h = canvas.height;
  ctx.fillStyle = frame.background ?? "#ffffff";
  ctx.fillRect(0, 0, w, h);
  if (asset) {
    const video = asset instanceof HTMLVideoElement;
    const aw = video ? asset.videoWidth : asset.width,
      ah = video ? asset.videoHeight : asset.height;
    const ratio = video
      ? Math.min(w / aw, h / ah)
      : Math.min((w * 0.9) / aw, (h * 0.79) / ah);
    if (aw && ah)
      ctx.drawImage(
        asset,
        (w - aw * ratio) / 2,
        (h - ah * ratio) / 2 - (video ? 0 : 14),
        aw * ratio,
        ah * ratio,
      );
  } else {
    ctx.fillStyle = "#65737d";
    ctx.font = "24px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(
      frame.clip ? "Reconnect this clip" : "Draw in Sketch to add artwork",
      w / 2,
      h / 2,
    );
  }
  if (frame.caption) {
    ctx.font = "500 28px system-ui";
    ctx.textAlign = "center";
    const lines: string[] = [];
    for (const word of frame.caption.split(/\s+/)) {
      const i = lines.length - 1;
      if (i < 0 || ctx.measureText(lines[i] + " " + word).width > w - 90)
        lines.push(word);
      else lines[i] += " " + word;
    }
    ctx.fillStyle = "rgba(11,28,41,.84)";
    ctx.fillRect(0, h - 26 - 35 * lines.length, w, h);
    ctx.fillStyle = "white";
    lines.forEach((line, i) =>
      ctx.fillText(line, w / 2, h - 22 - (lines.length - i - 1) * 35, w - 60),
    );
  }
}
function seek(video: HTMLVideoElement, offset: number) {
  if (Math.abs(video.currentTime - offset) < 0.02 && video.readyState >= 2)
    return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Could not seek to this clip.")),
      4500,
    );
    video.onseeked = () => {
      clearTimeout(timer);
      resolve();
    };
    video.currentTime = offset;
  });
}
export function Storyboard({
  drawing,
  shots,
  imageOnly,
  paused,
  change,
  title,
  id,
  enabled,
}: {
  drawing?: Sketch;
  shots?: Shot[];
  imageOnly: boolean;
  paused: boolean;
  change: (s: Shot[], field?: string) => void;
  title: string;
  id?: string;
  enabled: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const clips = useRef(new Map<string, HTMLVideoElement>());
  const [selected, choose] = useState(0);
  const list = imageOnly || !shots ? [blank] : shots;
  const index = Math.min(list.length - 1, selected);
  const shot = list[index];
  const [playing, play] = useState(false);
  const [recording, record] = useState(false);
  const [issue, warn] = useState("");
  const [version, refresh] = useState(0);
  const [movie, setMovie] = useState<Blob>();
  const [item, setItem] = useState("");
  const [saving, save] = useState(false);
  const current = useRef<AbortController | null>(null);
  const clip = shot.clip;
  const shape = shot.sketch ?? drawing;
  const seconds = list.reduce((n, s) => n + s.seconds, 0);
  useEffect(() => {
    const library = clips.current;
    return () => {
      current.current?.abort();
      for (const v of library.values()) {
        v.pause();
        URL.revokeObjectURL(v.src);
      }
    };
  }, []);
  useEffect(() => {
    if (paused) current.current?.abort();
  }, [paused]);
  useEffect(() => {
    if (playing || !canvas.current) return;
    let cancelled = false;
    async function show() {
      const video = clip ? clips.current.get(clip) : undefined;
      const image = !clip && shape?.length ? new Image() : undefined;
      if (image && shape) {
        image.src = await sketchImage(shape, 1000, true);
        await image.decode();
      }
      if (video) {
        video.pause();
        await seek(video, Math.min(shot.trim ?? 0, video.duration - 0.01));
      }
      if (!cancelled && canvas.current)
        render(canvas.current, shot, video ?? image);
    }
    show().catch(() => {
      if (!cancelled) warn("Could not preview this frame.");
    });
    return () => {
      cancelled = true;
    };
  }, [shot, shape, clip, playing, version]);
  function patch(fields: Partial<Shot>, field?: string) {
    setMovie(undefined);
    setItem("");
    change(
      list.map((s, i) => (i === index ? { ...s, ...fields } : s)),
      field,
    );
  }
  function move(next: number) {
    const items = [...list];
    items.splice(index, 1);
    items.splice(next, 0, shot);
    change(items);
    choose(next);
    setMovie(undefined);
  }
  async function attach(file: File) {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = URL.createObjectURL(file);
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = reject;
      });
      if (!Number.isFinite(video.duration) || video.duration < 0.5)
        throw Error();
      const key = clip ?? crypto.randomUUID();
      const previous = clips.current.get(key);
      if (previous) URL.revokeObjectURL(previous.src);
      clips.current.set(key, video);
      refresh((n) => n + 1);
      patch({
        clip: key,
        sketch: undefined,
        trim: 0,
        seconds: Math.min(video.duration, 30),
      });
    } catch {
      URL.revokeObjectURL(video.src);
      warn("Choose a supported video at least half a second long.");
    }
  }
  async function run(exporting = false) {
    const c = canvas.current;
    if (!c || playing || paused) return;
    const controller = new AbortController(),
      signal = controller.signal;
    current.current = controller;
    warn("");
    play(true);
    record(exporting);
    let recorder: MediaRecorder | undefined;
    let finish: Promise<Blob> | undefined;
    try {
      const assets = await Promise.all(
        list.map(async (s) => {
          if (s.clip) {
            const video = clips.current.get(s.clip);
            if (!video)
              throw Error("Reconnect all local clips before playback.");
            return video;
          }
          const shapes = s.sketch ?? drawing;
          if (shapes?.length) {
            const img = new Image();
            img.src = await sketchImage(shapes, 1000, true);
            await img.decode();
            return img;
          }
        }),
      );
      if (exporting) {
        if (typeof MediaRecorder === "undefined" || !c.captureStream)
          throw Error(
            "This browser does not support recording the storyboard.",
          );
        const chunks: Blob[] = [];
        recorder = new MediaRecorder(c.captureStream(24), {
          videoBitsPerSecond: 2000000,
        });
        finish = new Promise<Blob>((resolve, reject) => {
          recorder!.ondataavailable = (e) => {
            if (e.data.size) chunks.push(e.data);
          };
          recorder!.onstop = () =>
            resolve(new Blob(chunks, { type: recorder!.mimeType }));
          recorder!.onerror = () => reject(Error("Video export failed."));
        });
      }
      for (const [i, s] of list.entries()) {
        if (signal.aborted) return;
        choose(i);
        const asset = assets[i],
          v = asset instanceof HTMLVideoElement ? asset : undefined;
        if (v) {
          await seek(v, Math.min(s.trim ?? 0, v.duration - 0.01));
          await v.play();
        }
        if (signal.aborted) return;
        render(c, s, asset);
        if (i === 0) recorder?.start();
        const start = performance.now();
        await new Promise<void>((resolve) => {
          function draw() {
            if (
              signal.aborted ||
              performance.now() - start >= s.seconds * 1000
            ) {
              resolve();
              return;
            }
            render(c!, s, asset);
            requestAnimationFrame(draw);
          }
          draw();
        });
        v?.pause();
      }
      recorder?.stop();
      if (finish) {
        const blob = await finish;
        if (!signal.aborted) {
          setMovie(blob);
          setItem("");
          downloadBlob(
            blob,
            title + (blob.type.includes("mp4") ? ".mp4" : ".webm"),
          );
        }
      }
    } catch (e) {
      if (!signal.aborted) warn((e as Error).message);
    } finally {
      if (recorder?.state === "recording") recorder.stop();
      recorder?.stream.getTracks().forEach((t) => t.stop());
      clips.current.forEach((v) => v.pause());
      current.current = null;
      play(false);
      record(false);
    }
  }
  return (
    <>
      <canvas
        data-story
        data-shot={imageOnly ? undefined : index + 1}
        ref={canvas}
        width={960}
        height={540}
        aria-label={imageOnly ? "Image reference" : "Storyboard preview"}
        className="mx-auto block max-h-[41dvh] w-auto max-w-full rounded-xl border border-stone-200 bg-white"
      />
      {!imageOnly && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {playing ? (
              <button
                className="studio-btn bg-stone-200"
                onClick={() => current.current?.abort()}
              >
                <Square size={13} />
                {recording ? "Cancel export" : "Stop"}
              </button>
            ) : (
              <>
                <button
                  className="studio-btn bg-[#b8f56d]"
                  disabled={paused}
                  onClick={() => run()}
                >
                  <Play size={14} />
                  Play sequence
                </button>
                <button
                  className="studio-btn"
                  disabled={paused}
                  onClick={() => run(true)}
                >
                  <Download size={14} />
                  Export video
                </button>
                {movie && enabled && (
                  <button
                    className="studio-btn"
                    disabled={paused || saving}
                    onClick={async () => {
                      save(true);
                      try {
                        setItem(
                          (
                            await upload(
                              id,
                              movie,
                              title,
                              movie.type.includes("mp4") ? "mp4" : "webm",
                            )
                          ).itemId,
                        );
                      } catch (e) {
                        warn((e as Error).message);
                      } finally {
                        save(false);
                      }
                    }}
                  >
                    Save export to Library
                  </button>
                )}
                {item && <LibraryLink itemId={item} />}
              </>
            )}
            <span className="ml-auto text-xs text-stone-500">
              {index + 1} / {list.length} · {Number(seconds.toFixed(1))} s
            </span>
          </div>
          <fieldset
            disabled={playing || paused}
            className="space-y-3 rounded-xl border border-stone-200 bg-white p-3"
          >
            <div className="flex gap-1 overflow-x-auto pb-1">
              {list.map((s, i) => (
                <button
                  key={i}
                  aria-label={"Shot " + (i + 1)}
                  aria-pressed={index === i}
                  className="studio-btn max-w-44 shrink-0 border border-stone-200"
                  style={{ flexBasis: Math.min(180, 84 + s.seconds * 8) }}
                  onClick={() => choose(i)}
                >
                  <span className="truncate">
                    {i + 1} ·{" "}
                    {s.caption ||
                      (s.clip ? "Clip" : s.sketch ? "Still" : "Sketch")}
                  </span>
                  <small>{+s.seconds.toFixed(1)}s</small>
                </button>
              ))}
              <button
                className="studio-btn"
                disabled={list.length >= 24}
                onClick={() => {
                  change([...list, blank]);
                  choose(list.length);
                  setMovie(undefined);
                }}
              >
                <Plus size={13} />
                Shot
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="min-w-0 flex-1 rounded-md border p-2"
                value={shot.caption}
                maxLength={300}
                placeholder="Caption"
                aria-label="Caption"
                onChange={(e) =>
                  patch({ caption: e.target.value }, "caption" + index)
                }
              />
              <label className="text-xs">
                Seconds{" "}
                <input
                  className="w-16 rounded border p-1"
                  type="number"
                  step=".5"
                  min=".5"
                  max="30"
                  value={shot.seconds}
                  onChange={(e) =>
                    patch(
                      {
                        seconds: Math.max(
                          0.5,
                          Math.min(30, Number(e.target.value)),
                        ),
                      },
                      "time",
                    )
                  }
                />
              </label>
              <input
                type="color"
                title="Background"
                aria-label="Shot background"
                value={shot.background ?? "#ffffff"}
                onChange={(e) => patch({ background: e.target.value }, "color")}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                className="studio-btn"
                disabled={!drawing?.length}
                onClick={() =>
                  patch({ sketch: drawing, clip: undefined, trim: undefined })
                }
              >
                <Camera size={14} />
                Capture sketch
              </button>
              {(shot.sketch || clip) && (
                <button
                  className="studio-btn"
                  onClick={() =>
                    patch({
                      sketch: undefined,
                      clip: undefined,
                      trim: undefined,
                    })
                  }
                >
                  Use live artwork
                </button>
              )}
              <label className="studio-btn cursor-pointer">
                <Film size={14} />
                {clip ? "Reconnect clip" : "Add clip"}
                <input
                  className="sr-only"
                  type="file"
                  accept="video/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void attach(file);
                    e.target.value = "";
                  }}
                />
              </label>
              {clip && (
                <label className="text-xs">
                  Trim start (s){" "}
                  <input
                    type="number"
                    min="0"
                    step=".1"
                    className="w-16 rounded border p-1"
                    value={shot.trim ?? 0}
                    onChange={(e) =>
                      patch(
                        {
                          trim: Math.max(
                            0,
                            Math.min(
                              Number(e.target.value),
                              (clips.current.get(clip)?.duration ?? 86400) -
                                0.1,
                            ),
                          ),
                        },
                        "trim",
                      )
                    }
                  />
                </label>
              )}
              <button
                className="studio-btn ml-auto"
                aria-label="Move shot earlier"
                disabled={!index}
                onClick={() => move(index - 1)}
              >
                <ArrowLeft size={14} />
              </button>
              <button
                className="studio-btn"
                aria-label="Move shot later"
                disabled={index === list.length - 1}
                onClick={() => move(index + 1)}
              >
                <ArrowRight size={14} />
              </button>
              <button
                className="studio-btn"
                aria-label="Duplicate shot"
                disabled={list.length >= 24}
                onClick={() => {
                  const next = [...list];
                  next.splice(index, 0, shot);
                  change(next);
                  choose(index + 1);
                  setMovie(undefined);
                }}
              >
                <Copy size={14} />
              </button>
              <button
                className="studio-btn"
                aria-label="Delete shot"
                disabled={list.length === 1}
                onClick={() => {
                  change(list.filter((_, i) => i !== index));
                  setMovie(undefined);
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
            <p className="text-xs text-stone-500">
              Uncaptured shots follow your artwork. Export records a silent
              video in real time. Reconnect local clips after leaving this view.
              Use Library for audio and further edits.
            </p>
          </fieldset>
        </>
      )}
      {issue && (
        <p className="text-xs text-red-700" role="alert">
          {issue}
        </p>
      )}
    </>
  );
}
