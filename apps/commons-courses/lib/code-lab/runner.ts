import { languageOf, usesAVR } from "./languages.ts";
import type { CellResult } from "./notebook";
import type { Component, Project } from "./project";
export type Update =
  | ({ type: "cell" } & CellResult)
  | { type: "ready"; info: string }
  | { type: "frame"; values: number[]; text: string; time: number }
  | { type: "done" }
  | { type: "error"; text: string };

// Only the relay runs in this document. It has neither app origin nor network
// access. Messages cross a private port and learner programs run in a new worker.
const relay = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'">
<script>
addEventListener("message", e=>{
  if(e.source!==parent || !e.ports[0])return;
  const channel=e.ports[0];
  const worker=new Worker(URL.createObjectURL(new Blob([e.data.source],{type:"text/javascript"})));
  worker.onmessage=event=>channel.postMessage(event.data);
  worker.onerror=event=>channel.postMessage({type:"error",text:event.message||"The program stopped unexpectedly."});
  channel.onmessage=event=>worker.postMessage(event.data);
  worker.postMessage(e.data.payload);
},{once:true});
</script>`;

async function asset(name: string) {
  const response = await fetch("/code-runtime/" + name);
  if (!response.ok)
    throw new Error("Runtime unavailable. Refresh the page and try again.");
  return response;
}

export function runProject(
  project: Project,
  onUpdate: (event: Update) => void,
) {
  let closed = false;
  let worker: Worker | undefined,
    frame: HTMLIFrameElement | undefined,
    port: MessagePort | undefined;
  let lastFrame = 0;
  const timer = window.setTimeout(
    () =>
      fail(
        "The compiler took too long to load. Check your connection and retry.",
      ),
    90000,
  );
  let deadline = 0;
  function stop() {
    closed = true;
    clearTimeout(timer);
    clearTimeout(deadline);
    worker?.terminate();
    port?.close();
    frame?.remove();
  }
  function fail(text: string) {
    if (!closed) {
      stop();
      onUpdate({ type: "error", text });
    }
  }
  function receive({ data }: MessageEvent<Update>) {
    if (closed || !data) return;
    if (data.type === "error") fail(String(data.text).slice(0, 3000));
    if (data.type === "done") {
      stop();
      onUpdate({ type: "done" });
    }
    if (data.type === "ready" && !deadline) {
      clearTimeout(timer);
      deadline = window.setTimeout(
        () => fail("Run limit reached. Run again to continue."),
        project.board === "javascript" || project.board === "python"
          ? 10000
          : 180000,
      );
      onUpdate({ type: "ready", info: String(data.info).slice(0, 80) });
    }
    if (
      data.type === "cell" &&
      project.board === "notebook" &&
      Number.isInteger(data.index) &&
      typeof data.text === "string" &&
      Array.isArray(data.plot)
    ) {
      clearTimeout(deadline);
      onUpdate({
        type: "cell",
        index: data.index,
        text: data.text.slice(0, 5000),
        plot: data.plot.slice(0, 500).filter(Number.isFinite),
        error: data.error ? String(data.error).slice(0, 2000) : undefined,
      });
    }
    if (
      data.type === "frame" &&
      Array.isArray(data.values) &&
      typeof data.text === "string" &&
      Number.isFinite(data.time)
    ) {
      if (performance.now() - lastFrame < 12 && !data.text) return;
      lastFrame = performance.now();
      onUpdate({
        type: "frame",
        time: data.time,
        text: data.text.slice(0, 2048),
        values: data.values
          .slice(0, 16)
          .map((n) => (Number.isFinite(n) ? n : 0)),
      });
    }
  }
  async function launch() {
    if (usesAVR(project)) {
      worker = new Worker("/code-runtime/uno.worker.js", { type: "module" });
      worker.onmessage = receive;
      worker.onerror = (e) => fail(e.message || "Uno simulation stopped.");
      worker.postMessage({ project });
      return;
    }
    const language = languageOf(project);
    const javascript = language === "javascript" || language === "typescript";
    const [source, runtime, wasm] = await Promise.all([
      asset("sandbox.worker.js").then((r) => r.text()),
      language === "typescript"
        ? asset("typescript.js").then((r) => r.text())
        : javascript
          ? ""
          : asset("micropython.mjs").then((r) => r.text()),
      javascript
        ? null
        : asset(
            project.board === "notebook"
              ? "micropython-ulab.wasm"
              : "micropython.wasm",
          ).then((r) => r.arrayBuffer()),
    ]);
    if (closed) return;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = receive;
    frame = document.createElement("iframe");
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.srcdoc = relay;
    frame.onload = () =>
      frame?.contentWindow?.postMessage(
        { source, payload: { project, runtime, wasm } },
        "*",
        [channel.port2],
      );
    document.body.append(frame);
  }
  void launch().catch((e) => fail(String(e)));
  return {
    stop,
    cell(index: number, source: string) {
      clearTimeout(deadline);
      deadline = window.setTimeout(
        () =>
          fail(
            "Cell exceeded 15 seconds. Restart and try a smaller experiment.",
          ),
        15000,
      );
      port?.postMessage({ cell: { index, source } });
    },
    inputs(components: Component[]) {
      (worker ?? port)?.postMessage({ components });
    },
    serial(byte: string) {
      // This port only talks to the isolated AVR worker. No device access.
      if (!closed && byte.length === 1)
        worker?.postMessage({ serial: byte.charCodeAt(0) });
    },
    pause(paused: boolean) {
      worker?.postMessage({ paused });
    },
  };
}
