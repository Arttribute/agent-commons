"use client";

import { useCallback, useRef, useState } from "react";
import { reason } from "@/components/developers/kit";

/** What the footer under a result says. */
export type Receipt = { requestId: string | null; ms: number; firstMs?: number; model?: string; inputTokens?: number; outputTokens?: number; usd?: number };

export class PlayError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null, readonly requestId: string | null) { super(message); }
}

export type PlayCall = (path: string, init?: RequestInit) => Promise<Response>;

/** Calls the public API through the console, which adds a short-lived key on the server. */
export function usePlayCall(projectId: string | undefined): PlayCall {
  return useCallback(async (path, init = {}) => {
    if (!projectId) throw new PlayError("Choose a project first.", 400, null, null);
    const response = await fetch(`/api/developers/play/${projectId}/${path}`, {
      ...init, cache: "no-store",
      headers: { ...(typeof init.body === "string" ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
    if (response.ok) return response;
    const body = await response.json().catch(() => ({}));
    const error = (body as { error?: { code?: string; type?: string } }).error;
    throw new PlayError(
      reason(body, response.status === 413 ? "That file is too large for the playground." : "The request failed. Try again."),
      response.status, (typeof error === "object" && (error?.code ?? error?.type)) || null, response.headers.get("x-request-id"),
    );
  }, [projectId]);
}

/** One run at a time, which can be stopped. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PlayError | null>(null);
  const abort = useRef<AbortController | null>(null);
  const run = useCallback(async (work: (signal: AbortSignal) => Promise<void>) => {
    abort.current?.abort();
    const mine = (abort.current = new AbortController());
    setBusy(true);
    setError(null);
    try {
      await work(mine.signal);
    } catch (cause) {
      if (!mine.signal.aborted) setError(cause instanceof PlayError ? cause : new PlayError(cause instanceof Error ? cause.message : "Something went wrong. Try again.", 0, null, null));
    } finally {
      if (abort.current === mine) { abort.current = null; setBusy(false); }
    }
  }, []);
  const stop = useCallback(() => { abort.current?.abort(); abort.current = null; setBusy(false); }, []);
  return { busy, error, run, stop, setError };
}

/** Server-sent events, one JSON object at a time. */
export async function* events(response: Response): AsyncGenerator<Record<string, any> & { type: string }> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += value ?? "";
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = done ? "" : parts.pop() ?? "";
      for (const part of parts) {
        const data = part.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (!data || data === "[DONE]") continue;
        try { yield JSON.parse(data); } catch { /* A partial line carries nothing to show. */ }
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

export const readFile = (file: Blob) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result));
  reader.onerror = () => fail(new Error("The file could not be read."));
  reader.readAsDataURL(file);
});

/** Shrinks a photo so it fits the playground's upload size, and leaves small ones alone. */
export async function fitImage(file: File, most = 3_000_000): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Use a PNG, JPEG or WebP image.");
  if (file.size <= most) return file;
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, 2048 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  if (!small || small.size > 4_000_000) throw new Error("That image is too large. Use one under 4 MB.");
  return small;
}

const kept = new Map<string, unknown>();
/** State that outlives a visit to another playground, but not a reload. */
export function useKept<T>(name: string, initial: T | (() => T)): [T, (next: T | ((now: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(name) ? (kept.get(name) as T) : typeof initial === "function" ? (initial as () => T)() : initial));
  const set = useCallback((next: T | ((now: T) => T)) => setValue((now) => {
    const made = typeof next === "function" ? (next as (now: T) => T)(now) : next;
    kept.set(name, made);
    return made;
  }), [name]);
  return [value, set];
}
