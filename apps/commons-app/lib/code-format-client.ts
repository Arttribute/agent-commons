import type { CodeDisplay } from "./code-display";

type Job = { id: number; code: string; language: string; done?: (result: CodeDisplay | null) => void };
let worker: Worker | undefined;
let next = 0;
let running: Job | undefined;
let timeout: number;
const queue: Job[] = [];

// Share the parser bundle across code blocks. Process one at a time so a
// change of file or streaming response can cancel any queued work.
function pump() {
  if (running) return;
  window.clearTimeout(timeout);
  const job = queue.shift();
  if (!job) {
    timeout = window.setTimeout(() => {
      worker?.terminate();
      worker = undefined;
    }, 45_000);
    return;
  }
  running = job;
  const finish = (display: CodeDisplay | null, failed = false) => {
    if (running !== job) return;
    if (failed) {
      worker?.terminate();
      worker = undefined;
    }
    running = undefined;
    job.done?.(display);
    pump();
  };
  try {
    worker ??= new Worker(new URL("./code-format.worker.ts", import.meta.url));
    worker.onmessage = ({ data }) => {
      if (data.id === job.id) finish(data.display);
    };
    worker.onerror = () => finish(null, true);
    timeout = window.setTimeout(() => finish(null, true), 12_000);
    worker.postMessage({ id: job.id, language: job.language, code: job.code });
  } catch {
    finish(null, true);
  }
}

export function requestFormat(code: string, language: string, done: Job["done"]) {
  const job: Job = { id: next++, code, language, done };
  const timer = window.setTimeout(() => {
    queue.push(job);
    pump();
  }, 220);
  return () => {
    window.clearTimeout(timer);
    job.done = undefined;
    const index = queue.indexOf(job);
    if (index >= 0) queue.splice(index, 1);
  };
}
