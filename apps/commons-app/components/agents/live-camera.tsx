"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Maximize2, Minimize2, SwitchCamera, Video, VideoOff, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function useLiveCamera(active: boolean) {
  const [stream, setStream] = useState<MediaStream>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expanded, expand] = useState(false);
  const [front, setFront] = useState(true);
  const feed = useRef<MediaStream | undefined>(undefined);
  const video = useRef<HTMLVideoElement>(null);
  const serial = useRef(0);
  const stop = useCallback(() => {
    serial.current++;
    feed.current?.getTracks().forEach(track => track.stop());
    feed.current = undefined;
    if (video.current) video.current.srcObject = null;
    setStream(undefined);
    setLoading(false);
    setError("");
    expand(false);
  }, []);
  useEffect(() => {
    if (!active) { stop(); return; }
    const hide = () => { if (document.hidden) stop(); };
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [active, stop]);
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);

  const start = async (selfie: boolean) => {
    stop();
    if (!active) return;
    const attempt = serial.current;
    setLoading(true);
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: selfie ? "user" : "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (attempt !== serial.current || document.hidden) {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      const track = next.getVideoTracks()[0];
      track.addEventListener("ended", () => { if (feed.current === next) stop(); }, { once: true });
      setFront((track.getSettings().facingMode ?? (selfie ? "user" : "environment")) === "user");
      feed.current = next;
      setStream(next);
    } catch {
      if (serial.current === attempt) setError("Camera unavailable. Check camera permissions or try another device.");
    } finally {
      if (serial.current === attempt) setLoading(false);
    }
  };

  const snapshot = useCallback(() => {
    const source = video.current;
    if (!source || document.hidden || !feed.current?.active || source.readyState < 2 || !source.videoWidth) return;
    const still = document.createElement("canvas");
    const ratio = Math.min(1, 960 / Math.max(source.videoWidth, source.videoHeight));
    still.width = Math.round(source.videoWidth * ratio);
    still.height = Math.round(source.videoHeight * ratio);
    const ctx = still.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(source,0,0,still.width,still.height);
    for (const quality of [0.76,0.54,0.32]) {
      const frame = still.toDataURL("image/jpeg",quality);
      if (frame.length < 240000 && frame.startsWith("data:image/jpeg;base64,")) return frame;
    }
  }, []);
  return { stream, loading, error, start, stop, expanded, expand, front, video, snapshot };
}
type Camera = ReturnType<typeof useLiveCamera>;

export function CameraButton({ camera }: { camera: Camera }) {
  const { loading, stream, stop, start } = camera;
  const label = loading ? "Cancel camera" : stream ? "Stop camera" : "Share camera when speaking";
  return <button type="button" title={label} aria-label={label} aria-pressed={!!stream}
    className={cn("grid size-9 shrink-0 place-items-center rounded-full",stream ? "bg-foreground text-background" : "bg-muted hover:bg-accent")}
    onClick={() => loading || stream ? stop() : void start(true)}>
    {loading ? <Loader2 className="size-4 animate-spin" /> : stream ? <VideoOff className="size-[18px]" /> : <Video className="size-[18px]" />}
  </button>;
}

export function CameraPreview({ camera, compact }: { camera: Camera; compact?: boolean }) {
  const { stream, front, video, expanded, expand, stop, start, error } = camera;
  if (error) return <p role="alert" className="px-1 text-sm text-destructive">{error}</p>;
  if (!stream) return null;
  const label = expanded ? "Shrink camera" : "Expand camera";
  const button = "grid size-8 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-white";
  return <div className={cn("relative z-10 mx-auto aspect-video w-full max-w-[min(100%,46dvh)] shrink-0 overflow-hidden rounded-2xl bg-black text-white shadow-card",
    compact && "max-md:max-w-[min(100%,25dvh)]",
    expanded ? "md:max-w-[min(100%,80dvh)]" : "md:absolute md:bottom-full md:right-1 md:mb-1 md:w-[min(12rem,48%)]")}>
    <video ref={video} muted autoPlay playsInline aria-label="Your camera" className={cn("size-full object-contain", front && "-scale-x-100")} />
    <div className="absolute right-1.5 top-1.5 flex gap-1">
      <button type="button" aria-label="Switch camera" className={cn(button, "md:hidden")} onClick={() => void start(!front)}><SwitchCamera className="size-4" /></button>
      <button type="button" aria-label={label} title={label} className={cn(button,"hidden md:grid")} onClick={() => expand(!expanded)}>
        {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
      </button>
      <button type="button" aria-label="Close camera preview and stop sharing" title="Stop camera" className={button} onClick={stop}><X className="size-4" /></button>
    </div>
    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 pb-1.5 pt-4 text-center text-[11px]">Shares a frame when you speak</span>
  </div>;
}
