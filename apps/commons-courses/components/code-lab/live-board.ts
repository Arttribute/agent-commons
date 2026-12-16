import {
  equal,
  pointerSchema,
  reconcile,
  sameContent,
  type SharedState,
  type Peer,
  type SharedAction,
  type ShareMode,
  type Cursor,
} from "@/lib/code-lab/together";
import type { Project } from "@/lib/code-lab/project";
import { localDescription } from "./rtc-description";

class ShareError extends Error {
  status = 0;
}
export async function togetherRequest(action: SharedAction) {
  const response = await fetch("/api/code-lab/together", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-commonlab-studio": "1" },
    cache: "no-store",
    body: JSON.stringify(action),
    keepalive: action.op === "leave",
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new ShareError(data?.error || "The board could not sync.");
    error.status = response.status;
    throw error;
  }
  return data as SharedState;
}
export type LiveStatus = {
  key: string;
  mode: ShareMode;
  manages: boolean;
  peers: Peer[];
  state: "live" | "saving" | "offline" | "conflict" | "ended";
  paused: boolean;
  error?: string;
};
type Link = {
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  started: number;
};
export function locked(s?: LiveStatus) {
  return (
    !!s &&
    (s.state === "conflict" ||
      s.state === "ended" ||
      s.paused ||
      (!s.manages && s.mode !== "edit"))
  );
}

// Peer connections carry only pointers and revision notifications. No
// unverified project content, scripts or credentials enter through a peer.
export class LiveBoard {
  key: string;
  tab: string;
  base: Project;
  local: Project;
  revision: number;
  incoming?: Project;
  status: LiveStatus;
  pointer: Cursor | null = null;
  pointers = new Map<string, Cursor | null>();
  links = new Map<string, Link>();
  ice: RTCIceServer[];
  remote: (p: Project, base: Project, theirs: Project) => void;
  notify: (s: LiveStatus) => void;
  pressing = false;
  private timer?: number;
  private busy = false;
  private closed = false;
  private wake = false;
  private lastRead = 0;
  private lastMove = 0;
  private fresh = 0;
  constructor(
    tab: string,
    initial: SharedState,
    remote: LiveBoard["remote"],
    notify: LiveBoard["notify"],
  ) {
    this.tab = tab;
    this.key = initial.key;
    this.local = this.base = initial.project!;
    this.revision = initial.rev;
    this.ice = initial.ice ?? [];
    this.status = {
      key: this.key,
      peers: initial.peers ?? [],
      mode: initial.mode,
      manages: initial.manages,
      state: "live",
      paused: !!initial.paused,
    };
    this.notify = notify;
    this.remote = remote;
    this.lastRead = Date.now();
    this.notify(this.status);
    this.receive(initial);
    this.schedule(180);
  }
  private set(patch: Partial<LiveStatus>) {
    if (this.closed) return;
    const next = { ...this.status, ...patch };
    if (!equal(this.status, next)) {
      this.status = next;
      this.notify(next);
    }
  }
  private ids() {
    return { key: this.key, tab: this.tab };
  }
  private schedule(ms: number) {
    if (this.closed || this.status.state === "ended") return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.sync(), ms);
  }
  private get dirty() {
    return !sameContent(this.base, this.local);
  }
  edit(project: Project) {
    if (this.closed || this.local === project) return;
    this.local = project;
    if (!locked(this.status) && this.dirty) {
      this.set({ state: "saving" });
      this.schedule(75);
    }
  }
  private update(theirs: Project) {
    const before = this.base;
    this.base = theirs;
    if (this.incoming) {
      this.incoming = theirs;
      return;
    }
    const merged = reconcile(before, this.local, theirs);
    if (!merged) {
      this.incoming = theirs;
      this.set({
        state: "conflict",
        error:
          "Two people edited the same area. Keep a copy before choosing a version.",
      });
      return;
    }
    if (!sameContent(this.local, merged)) {
      this.local = merged;
      this.remote(merged, before, theirs);
    }
  }
  acceptShared() {
    if (!this.incoming) return;
    const next = this.incoming;
    this.incoming = undefined;
    this.local = next;
    this.remote(next, next, next);
    this.set({ state: "live", error: undefined });
    this.schedule(0);
  }
  private async sync() {
    if (this.busy) {
      this.wake = true;
      return;
    }
    if (this.closed || this.status.state === "ended") return;
    this.busy = true;
    try {
      const sent = this.local,
        writing =
          this.dirty &&
          !locked(this.status) &&
          Date.now() - this.lastRead < 5200;
      const data = await togetherRequest(
        writing
          ? { ...this.ids(), op: "write", rev: this.revision, project: sent }
          : {
              ...this.ids(),
              op: "read",
              rev: this.revision,
              cursor: this.pointer,
            },
      );
      if (this.closed) return;
      if (!writing) this.lastRead = Date.now();
      this.receive(data);
      if (writing && !data.conflict) {
        this.revision = data.rev;
        this.base = sent;
        this.broadcast({ rev: data.rev });
      } else if (data.project && !this.pressing && data.rev >= this.revision) {
        this.revision = data.rev;
        this.update(data.project);
      }
      if (!this.incoming)
        this.set({ state: this.dirty ? "saving" : "live", error: undefined });
    } catch (e) {
      if (this.closed) return;
      if (e instanceof ShareError && e.status === 410) {
        try {
          const data = await togetherRequest({ ...this.ids(), op: "join" });
          if (!this.closed) {
            this.receive(data);
            this.wake = true;
          }
        } catch (error) {
          this.fail(error);
        }
      } else this.fail(e);
    } finally {
      this.busy = false;
      const connected =
        this.status.peers.length &&
        this.status.peers.every(
          (p) => this.links.get(p.tab)?.channel?.readyState === "open",
        );
      const delay = this.wake
        ? 10
        : this.status.state === "offline"
          ? 2500
          : this.dirty && !locked(this.status)
            ? 90
            : this.pressing
              ? 180
              : connected || document.hidden
                ? 3600
                : this.status.peers.length
                  ? 750
                  : 1500;
      this.wake = false;
      this.schedule(
        this.status.state === "offline"
          ? 2500
          : Math.min(delay, Math.max(120, 5500 - (Date.now() - this.lastRead))),
      );
    }
  }
  private fail(e: unknown) {
    if (e instanceof ShareError) {
      if (e.status === 423) {
        this.set({ paused: true });
        return;
      }
      if ([400, 401, 403, 404].includes(e.status)) {
        this.disconnect();
        this.set({ state: "ended", error: e.message });
        return;
      }
    }
    this.set({
      state: this.incoming ? "conflict" : "offline",
      error: "Trying to reconnect. Keep this tab open for unsaved changes.",
    });
  }
  async mode(mode: ShareMode) {
    if (!this.status.manages || this.closed || this.dirty)
      throw Error("Wait for your changes to sync.");
    const data = await togetherRequest({ ...this.ids(), op: "mode", mode });
    this.set({ mode: data.mode });
    this.broadcast({ rev: data.rev });
    this.schedule(0);
  }
  private receive(data: SharedState) {
    this.fresh = Date.now();
    this.set({ mode: data.mode, paused: !!data.paused, manages: data.manages });
    if (!data.peers) return;
    const peers = data.peers;
    for (const [id, link] of this.links) {
      if (
        !peers.some((p) => p.tab === id) ||
        link.pc.connectionState === "failed" ||
        (link.channel?.readyState !== "open" &&
          Date.now() - link.started > 18000)
      ) {
        link.pc.close();
        this.links.delete(id);
        this.pointers.delete(id);
      }
    }
    for (const p of peers) {
      const other = p.tab,
        description = data.signals?.[other];
      if (this.links.get(other)?.channel?.readyState !== "open")
        this.pointers.set(other, p.cursor ?? null);
      if (typeof RTCPeerConnection === "undefined" || peers.length > 7)
        continue;
      if (description?.type === "answer") {
        const pc = this.links.get(other)?.pc;
        if (pc?.signalingState === "have-local-offer")
          void pc.setRemoteDescription(description).catch(() => pc.close());
      } else if (description?.type === "offer" && this.tab > other)
        void this.connect(other, description);
      else if (!this.links.has(other) && this.tab < other)
        void this.connect(other);
    }
    this.set({ peers: peers.map(({ name, tab }) => ({ name, tab })) });
  }
  private async connect(other: string, offer?: RTCSessionDescriptionInit) {
    if (this.closed) return;
    this.links.get(other)?.pc.close();
    let link: Link | undefined;
    try {
      const pc = new RTCPeerConnection({ iceServers: this.ice });
      link = { pc, started: Date.now() };
      this.links.set(other, link);
      const bind = (channel: RTCDataChannel) => {
        if (
          !link ||
          this.closed ||
          channel.label !== "presence" ||
          link.channel
        ) {
          channel.close();
          return;
        }
        link.channel = channel;
        channel.onmessage = (e) => {
          if (
            this.closed ||
            Date.now() - this.fresh > 10000 ||
            typeof e.data !== "string" ||
            e.data.length > 500
          )
            return;
          try {
            const value = JSON.parse(e.data);
            if (Number.isSafeInteger(value?.rev) && value.rev > this.revision) {
              this.schedule(10);
              return;
            }
            const parsed = pointerSchema.nullable().safeParse(value);
            if (parsed.success) this.pointers.set(other, parsed.data);
          } catch {}
        };
        channel.onopen = () => this.broadcast(this.pointer);
      };
      if (offer) {
        pc.ondatachannel = (e) => bind(e.channel);
        await pc.setRemoteDescription(offer);
      } else
        bind(
          pc.createDataChannel("presence", {
            ordered: false,
            maxRetransmits: 0,
          }),
        );
      const sdp = await localDescription(
        pc,
        offer ? await pc.createAnswer() : await pc.createOffer(),
      );
      if (this.closed || this.links.get(other) !== link) return;
      await togetherRequest({
        ...this.ids(),
        op: "signal",
        to: other,
        description: { type: offer ? "answer" : "offer", sdp },
      });
    } catch {
      link?.pc.close();
    }
  }
  private broadcast(message: unknown) {
    if (Date.now() - this.fresh > 10000) return;
    const text = JSON.stringify(message);
    for (const { channel } of this.links.values())
      if (channel?.readyState === "open" && channel.bufferedAmount < 16000)
        try {
          channel.send(text);
        } catch {}
  }
  move(cursor: Cursor | null) {
    this.pointer = cursor;
    if (Date.now() - this.lastMove < 40 && cursor?.down === this.pressing)
      return;
    this.lastMove = Date.now();
    this.broadcast(cursor);
  }
  refresh() {
    this.schedule(0);
  }
  private disconnect() {
    for (const link of this.links.values()) link.pc.close();
    this.links.clear();
    this.pointers.clear();
    clearTimeout(this.timer);
  }
  close() {
    this.closed = true;
    this.disconnect();
    void togetherRequest({ ...this.ids(), op: "leave" }).catch(() => {});
  }
}
