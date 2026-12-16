"use client";
import { useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  PhoneCall,
} from "lucide-react";
import { type CallAction, callExpiry } from "@/lib/code-lab/guidance";
import type { Room } from "@/lib/code-lab/project";

async function signal(id: string, action: CallAction) {
  const response = await fetch(
    "/api/lab-workspaces/" + encodeURIComponent(id) + "/support",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
      keepalive: action.type === "end",
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw Error(result.error || "Could not reach the other person.");
  return result as {
    offer?: string;
    answer?: string;
    key?: string;
    name?: string;
    iceServers?: RTCIceServer[];
  };
}
type Link = {
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  key?: string;
  incoming: MediaStream;
  audio?: MediaStreamTrack;
  video?: MediaStreamTrack;
  source?: "camera" | "screen";
  timeout?: number;
  timer?: number;
};
async function localDescription(
  pc: RTCPeerConnection,
  desc: RTCSessionDescriptionInit,
) {
  await pc.setLocalDescription(desc);
  if (pc.iceGatheringState !== "complete")
    await new Promise<void>((resolve) => {
      function done() {
        window.clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
      function check() {
        if (pc.iceGatheringState === "complete") done();
      }
      const timer = window.setTimeout(done, 5500);
      pc.addEventListener("icegatheringstatechange", check);
      check();
    });
  const sdp = pc.localDescription?.sdp;
  if (!sdp) throw Error("Could not prepare a live connection.");
  return sdp;
}
function sendStatus(link: Link) {
  if (link.channel?.readyState === "open")
    link.channel.send(link.source ?? "off");
}
function release(link: Link, roomId: string) {
  window.clearTimeout(link.timeout);
  window.clearTimeout(link.timer);
  if (link.channel?.readyState === "open") link.channel.send("end");
  link.audio?.stop();
  link.video?.stop();
  link.incoming.getTracks().forEach((t) => t.stop());
  link.channel?.close();
  link.pc.close();
  if (link.key)
    void signal(roomId, { type: "end", key: link.key }).catch(() => {});
}
export function LiveHelp({ room }: { room: Room }) {
  const current = useRef<Link | null>(null);
  const generation = useRef(0);
  const remote = useRef<HTMLVideoElement>(null),
    local = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<
    "idle" | "connecting" | "waiting" | "connected"
  >("idle");
  const [name, setName] = useState("");
  const [error, report] = useState("");
  const [mic, setMic] = useState(false);
  const [source, show] = useState<Link["source"]>();
  const [receiving, setReceiving] = useState("off");
  const [pending, setPending] = useState(false);
  const roomId = room.id;
  useEffect(() => {
    function shutdown() {
      generation.current++;
      const link = current.current;
      current.current = null;
      if (link) release(link, roomId);
    }
    window.addEventListener("pagehide", shutdown);
    return () => {
      window.removeEventListener("pagehide", shutdown);
      shutdown();
    };
  }, [roomId]);
  function end(message = "") {
    generation.current++;
    const link = current.current;
    current.current = null;
    if (link) release(link, roomId);
    setPhase("idle");
    setName("");
    setMic(false);
    show(undefined);
    setReceiving("off");
    setPending(false);
    report(message);
  }
  async function start(key?: string) {
    if (phase !== "idle") return;
    const attempt = ++generation.current;
    setPhase("connecting");
    report("");
    try {
      const { iceServers } = await signal(roomId, { type: "ice" });
      if (attempt !== generation.current) return;
      const pc = new RTCPeerConnection({
        iceServers,
        bundlePolicy: "max-bundle",
      });
      const link: Link = { pc, incoming: new MediaStream(), key };
      current.current = link;
      const exists = () => current.current === link;
      const fail = (e: unknown) => {
        if (exists())
          end(e instanceof Error ? e.message : "Could not connect.");
      };
      const setTimeoutToEnd = (ms: number) => {
        window.clearTimeout(link.timeout);
        link.timeout = window.setTimeout(() => {
          if (exists()) end("No connection. Try again or use the tutor.");
        }, ms);
      };
      setTimeoutToEnd(callExpiry);
      function channel(dc: RTCDataChannel) {
        link.channel = dc;
        dc.onopen = () => {
          if (!exists()) return;
          window.clearTimeout(link.timeout);
          setPhase("connected");
          sendStatus(link);
          if (!key && link.key)
            void signal(roomId, { type: "end", key: link.key }).catch(() => {});
        };
        dc.onmessage = (e) => {
          if (!exists()) return;
          if (e.data === "end") end("Call ended.");
          else if (["screen", "camera", "off"].includes(e.data))
            setReceiving(e.data);
        };
        dc.onclose = () => {
          if (exists()) end("Call ended.");
        };
      }
      pc.ontrack = (e) => {
        if (!exists()) return;
        link.incoming.addTrack(e.track);
        if (remote.current) remote.current.srcObject = link.incoming;
      };
      pc.onconnectionstatechange = () => {
        if (!exists()) return;
        if (pc.connectionState === "failed" || pc.connectionState === "closed")
          end("Call disconnected. Try a different network.");
        else if (pc.connectionState === "disconnected") setTimeoutToEnd(12000);
        else if (pc.connectionState === "connected")
          window.clearTimeout(link.timeout);
      };
      if (key) {
        const request = await signal(roomId, { type: "read", key });
        if (!exists()) return;
        setName(request.name || "Learner");
        pc.ondatachannel = (event) => channel(event.channel);
        await pc.setRemoteDescription({ type: "offer", sdp: request.offer });
        for (const sender of pc.getTransceivers())
          sender.direction = "sendrecv";
        const answer = await localDescription(pc, await pc.createAnswer());
        if (!exists()) return;
        await signal(roomId, { type: "answer", key, answer });
        if (!exists())
          void signal(roomId, { type: "end", key }).catch(() => {});
      } else {
        channel(pc.createDataChannel("help"));
        pc.addTransceiver("audio", { direction: "sendrecv" });
        pc.addTransceiver("video", { direction: "sendrecv" });
        const offer = await localDescription(pc, await pc.createOffer());
        if (!exists()) return;
        const created = await signal(roomId, { type: "request", offer });
        if (!created.key) throw Error("No help request was created.");
        const token = (link.key = created.key);
        if (!exists()) {
          void signal(roomId, { type: "end", key: token }).catch(() => {});
          return;
        }
        setPhase("waiting");
        async function check() {
          if (!exists()) return;
          try {
            const result = await signal(roomId, { type: "read", key: token });
            if (!exists()) return;
            if (result.answer) {
              setName(result.name || "Educator");
              setPhase("connecting");
              setTimeoutToEnd(30000);
              await pc.setRemoteDescription({
                type: "answer",
                sdp: result.answer,
              });
            } else link.timer = window.setTimeout(check, 2400);
          } catch (e) {
            fail(e);
          }
        }
        void check();
      }
    } catch (e) {
      if (generation.current === attempt)
        end(
          e instanceof Error ? e.message : "This browser cannot start a call.",
        );
    }
  }
  async function toggle(kind: "mic" | "screen" | "camera") {
    const link = current.current;
    if (!link || pending) return;
    const audio = kind === "mic",
      media = audio ? "audio" : "video";
    const sender = link.pc
      .getTransceivers()
      .find((t) => t.receiver.track.kind === media)?.sender;
    if (!sender) return;
    const stop = audio ? !!link.audio : link.source === kind;
    let track: MediaStreamTrack | undefined;
    setPending(true);
    report("");
    try {
      if (!stop) {
        const stream =
          kind === "screen"
            ? await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
              })
            : await navigator.mediaDevices.getUserMedia(
                audio
                  ? { audio: true }
                  : {
                      video: {
                        width: { ideal: 640 },
                        height: { ideal: 360 },
                        frameRate: { ideal: 20 },
                      },
                    },
              );
        track = stream.getTracks()[0];
      }
      if (current.current !== link) {
        track?.stop();
        return;
      }
      await sender.replaceTrack(track ?? null);
      if (current.current !== link) {
        track?.stop();
        return;
      }
      if (audio) {
        link.audio?.stop();
        link.audio = track;
        setMic(!!track);
      } else {
        link.video?.stop();
        link.video = track;
        link.source = track && kind;
        if (local.current)
          local.current.srcObject = track ? new MediaStream([track]) : null;
        show(link.source);
        sendStatus(link);
      }
      if (track)
        track.onended = () => {
          if (current.current !== link) return;
          if (audio && link.audio === track) {
            link.audio = undefined;
            setMic(false);
          } else if (!audio && link.video === track) {
            link.source = undefined;
            link.video = undefined;
            show(undefined);
            sendStatus(link);
          }
        };
    } catch {
      track?.stop();
      if (current.current === link)
        report(
          "Media unavailable. Check this browser’s permissions or try another source.",
        );
    } finally {
      if (current.current === link) setPending(false);
    }
  }
  const live = phase === "connected";
  return (
    <div className="space-y-2.5 p-3 text-xs">
      {phase === "idle" ? (
        <>
          <h3 className="text-sm font-semibold">
            {room.manages ? "Help requests" : "Work with your educator"}
          </h3>
          <p className="leading-5 text-stone-600">
            Private one-to-one call. Your camera, microphone and screen stay off
            until you share them.
          </p>
          {room.manages ? (
            room.calls?.length ? (
              room.calls.map((r) => (
                <button
                  className="media-primary"
                  key={r.key}
                  onClick={() => void start(r.key)}
                >
                  <PhoneCall size={15} />
                  Answer {r.name}
                </button>
              ))
            ) : (
              <p>Waiting for a learner to request help.</p>
            )
          ) : (
            <button className="media-primary" onClick={() => void start()}>
              <PhoneCall size={15} />
              Request live help
            </button>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate">
            {live
              ? "With " + name
              : phase === "waiting"
                ? "Waiting for your educator…"
                : "Connecting…"}
          </p>
          <button
            className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-white"
            onClick={() => end()}
          >
            <PhoneOff size={14} />
            {live ? "End call" : "Cancel"}
          </button>
        </div>
      )}
      <div
        className={
          live ? "relative overflow-hidden rounded-lg bg-slate-950" : "hidden"
        }
      >
        <video
          className="aspect-video w-full object-contain"
          aria-label="Remote participant"
          autoPlay
          playsInline
          controls
          ref={remote}
        />
        {receiving === "off" && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center pb-6 text-white">
            Video off
          </span>
        )}
        <video
          aria-label="Your preview"
          className={
            source
              ? "absolute right-2 top-2 w-1/4 rounded-md bg-black"
              : "hidden"
          }
          autoPlay
          playsInline
          muted
          ref={local}
        />
      </div>
      {live && (
        <>
          <div className="flex flex-wrap items-center justify-center gap-1">
            <button
              disabled={pending}
              className="media-toggle"
              aria-pressed={mic}
              onClick={() => void toggle("mic")}
            >
              {mic ? <Mic size={14} /> : <MicOff size={14} />}{" "}
              {mic ? "Mute" : "Mic"}
            </button>
            <button
              disabled={pending}
              className="media-toggle"
              aria-pressed={source === "camera"}
              onClick={() => void toggle("camera")}
            >
              {source === "camera" ? (
                <Video size={14} />
              ) : (
                <VideoOff size={14} />
              )}{" "}
              Camera
            </button>
            {typeof navigator.mediaDevices?.getDisplayMedia === "function" && (
              <button
                disabled={pending}
                className="media-toggle"
                aria-pressed={source === "screen"}
                onClick={() => void toggle("screen")}
              >
                <MonitorUp size={14} />
                {source === "screen" ? "Stop sharing" : "Share screen"}
              </button>
            )}
          </div>
          <p className="text-center text-[11px] leading-4 text-stone-600">
            {source === "screen"
              ? "Screen shared. Share only your lab tab."
              : source === "camera"
                ? "Camera on"
                : "Video off"}{" "}
            · {mic ? "Mic on" : "Mic off"}
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-amber-800">
          {error}
        </p>
      )}
    </div>
  );
}
