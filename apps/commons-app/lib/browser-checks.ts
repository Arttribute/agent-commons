export type BrowserFrame = {
  checkId: string;
  agentId: string;
  name: string;
  index: number;
  label: string;
  state: "running" | "passed" | "failed";
  viewport?: string;
  image?: string;
  pointer?: { x: number; y: number };
};

export type BrowserCheck = {
  id: string;
  agentId: string;
  sessionId: string;
  frames: BrowserFrame[];
};

export function browserFrame(value: unknown, agentId: string): BrowserFrame | undefined {
  if (!value || typeof value !== "object" || !agentId) return;
  const f = value as BrowserFrame;
  if (f.agentId !== agentId || typeof f.checkId !== "string" ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(f.checkId) ||
    !Number.isInteger(f.index) || f.index < 0 || f.index > 64 ||
    !["running", "passed", "failed"].includes(f.state) ||
    typeof f.name !== "string" || typeof f.label !== "string" ||
    (f.viewport !== undefined && typeof f.viewport !== "string")) return;
  if (f.image !== undefined && (typeof f.image !== "string" || f.image.length > 250000 ||
    !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(f.image))) return;
  const pointer = f.pointer && [f.pointer.x, f.pointer.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)
    ? { x: f.pointer.x, y: f.pointer.y } : undefined;
  return { ...f, name: f.name.slice(0, 100), label: f.label.slice(0, 128), pointer };
}

export function appendFrame(checks: BrowserCheck[], frame: BrowserFrame, sessionId: string) {
  const current = checks.find(c => c.id === frame.checkId);
  const last = current?.frames.at(-1);
  if (current && (current.agentId !== frame.agentId || current.sessionId !== sessionId ||
    (last && (last.index >= frame.index || last.state !== "running")))) return checks;
  const next = { ...frame };
  if (last && frame.state !== "running") {
    next.image = last.image;
    next.viewport = last.viewport;
  }
  const check: BrowserCheck = {
    id: frame.checkId, sessionId, agentId: frame.agentId,
    frames: [...(current?.frames ?? []), next].slice(-48),
  };
  return [check, ...checks.filter(c => c.id !== frame.checkId)].slice(0, 4);
}

// Only the private voice endpoint sends this event stream. It ends with
// the same result envelope as the original JSON polling endpoint.
export async function voiceResult(response: Response, watch: (value: unknown) => void, screen?: (value: unknown) => void) {
  if (!response.headers.get("Content-Type")?.includes("text/event-stream")) return response.json();
  if (!response.body) throw new Error("Missing response");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Interrupted response");
      pending += value;
      let newline;
      while ((newline = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const event = JSON.parse(line.slice(5));
        if (event.error) throw new Error("Could not verify the action");
        if (event.screenRequest) screen?.(event.screenRequest);
        if (event.browserCheck) watch(event.browserCheck);
        if (event.data) return event;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
