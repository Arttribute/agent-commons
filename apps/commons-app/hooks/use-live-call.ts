"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Presence } from "@agent-commons/sdk/presence";
import { startLiveCall, type LiveCall, type LiveCallOptions, type LiveCallState, type LiveCallTicket, type LiveTurn } from "@agent-commons/sdk/realtime";
import { playAgentSpeech } from "@/lib/agent-speech";
import { sharePresence } from "@/lib/agent-presence";

export const callLabels: Record<LiveCallState, string> = {
  connecting: "Connecting", listening: "Listening", hearing: "Hearing you", thinking: "Thinking", speaking: "Speaking", ended: "Voice session ended",
};

type Options = {
  agentId?: string;
  connect: (offer: { sdp: string; channel: number }) => Promise<LiveCallTicket>;
  close: (id: string) => Promise<unknown>;
  task?: (callId: string, task: string, signal: AbortSignal) => void;
};
type Attempt = { controller: AbortController; release: () => void; live?: LiveCall };

export function useLiveCall(options?: Options) {
  const [stage] = useState(() => new Presence());
  const [state, setState] = useState<LiveCallState | null>(null);
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [reply, setReply] = useState<number | null>(null);
  const [externalVoice, setExternalVoice] = useState(false);
  const current = useRef<Attempt | null>(null);

  const stop = useCallback(() => {
    const attempt = current.current;
    if (!attempt) return;
    current.current = null;
    attempt.release();
    stage.reset();
    setMuted(false);
    setState(attempt.live ? "ended" : null);
  }, [stage]);

  useEffect(() => {
    const hide = () => { if (document.hidden) stop(); };
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [options?.agentId, stop]);

  // A chat launcher chooses its agent in the click handler. Open audio from
  // that gesture, before any async setup or React effects.
  async function start(target = options) {
    if (current.current || !target) return;
    const { agentId, connect, close } = target;
    setState("connecting");
    setError(null);
    setExternalVoice(false);
    setReply(null);
    setTurns([]);
    setSeconds(0);
    stage.reset();
    stage.set("connecting");
    const unshare = agentId && sharePresence(agentId, stage, true);
    const controller = new AbortController();
    let ticketId: string | undefined;
    let unfollow: (() => void) | undefined;
    let stopSpeech: (() => void) | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    // A ticket may arrive after cancel. Keep the request alive long enough
    // to explicitly close that metered call, even if WebRTC never opened.
    const closeTicket = () => {
      if (!ticketId) return;
      void close(ticketId).catch(() => undefined);
      ticketId = undefined;
    };
    const attempt: Attempt = {
      controller,
      release() {
        clearInterval(timer);
        stopSpeech?.();
        unfollow?.();
        if (unshare) unshare();
        controller.abort();
        closeTicket();
      },
    };
    current.current = attempt;
    try {
      const options: LiveCallOptions = {
        signal: controller.signal,
        workletUrl: "/live-audio.js",
        connect: async (offer) => {
          controller.signal.throwIfAborted();
          const ticket = await connect(offer);
          ticketId = ticket.id;
          if (current.current !== attempt) closeTicket();
          controller.signal.throwIfAborted();
          // The SDK attaches its output track after connect resolves. Use the
          // server's current choice even when the page cached an older agent.
          if ("speech" in ticket && ticket.speech) {
            options.playback = false;
            setExternalVoice(true);
          }
          return ticket;
        },
      };
      const live = await startLiveCall(options);
      if (current.current !== attempt) { void live.end(); return; }
      attempt.live = live;
      unfollow = stage.follow(live);
      setState(live.state);
      const started = Date.now();
      timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
      const captions = () => {
        if (current.current === attempt) setTurns(live.turns.filter((turn) => !turn.stopped).map((turn) => ({ ...turn })));
      };
      live.on("state", (next) => { if (current.current === attempt) setState(next); });
      live.on("task", ({ id }) => {
        if (current.current === attempt && ticketId && !controller.signal.aborted)
          target.task?.(ticketId, id, controller.signal);
      });
      live.on("caption", captions);
      live.on("blocked", captions);
      live.on("interrupted", captions);
      if (options.playback === false) {
        stopSpeech = playAgentSpeech(live, stage, setState, (message) => {
          if (current.current !== attempt) return;
          stop();
          setError(new Error(message));
        });
      }
      captions();
      live.on("reply", ({ ms }) => { if (current.current === attempt) setReply(ms); });
      live.on("ended", ({ reason }) => {
        if (current.current !== attempt) return;
        stop();
        if (reason === "connection") setError(new Error("The connection dropped. Check your network and try again."));
        if (reason === "microphone") setError(new Error("The microphone was disconnected."));
      });
    } catch (cause) {
      if (current.current !== attempt) return;
      stop();
      const name = cause instanceof Error ? cause.name : "";
      setError(name === "NotAllowedError" ? new Error("Allow microphone access for this site and try again.")
        : name === "NotFoundError" ? new Error("Connect a microphone and try again.")
        : cause instanceof Error && !(cause instanceof DOMException) ? cause : new Error("Could not start voice mode. Try again."));
    }
  }
  function mute() {
    const call = current.current?.live;
    if (!call) return;
    call.mute(!muted);
    setMuted(!muted);
  }
  return { stage, state, turns, error, muted, seconds, reply, externalVoice, start, stop, mute, on: state !== null && state !== "ended" };
}
