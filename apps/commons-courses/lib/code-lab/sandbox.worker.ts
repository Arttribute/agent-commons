// Executed only inside an opaque-origin sandbox. Python's JS bridge and user JS
// must never run in a worker belonging to the signed-in CommonLab origin.
import type { Component, Project } from "./project";

const machine = `
import sys
import asyncio
import _lab

class Pin:
    IN, OUT, PULL_UP, PULL_DOWN = 0, 1, 2, 3
    def __init__(self, n, mode=None, pull=None, value=None):
        if n not in list(range(23)) + [26, 27, 28]:
            raise ValueError("Use an exposed Pico GPIO number")
        self.n = n
        if value is not None:
            self.value(value)
    def value(self, v=None):
        if v is None:
            return _lab.digital(self.n)
        _lab.output(self.n, 65535 if v else 0, 0)
    __call__ = value
    def on(self):
        self.value(1)
    def off(self):
        self.value(0)
    def toggle(self):
        self.value(not self.value())

class ADC:
    def __init__(self, pin):
        self.n = pin.n if isinstance(pin, Pin) else pin
        if self.n in [0, 1, 2]:
            self.n += 26
        if self.n not in [26, 27, 28]:
            raise ValueError("ADC requires GP26, GP27 or GP28")
    def read_u16(self):
        return _lab.analog(self.n)

class PWM:
    def __init__(self, pin, freq=1000, duty_u16=0):
        self.n = pin.n if isinstance(pin, Pin) else Pin(pin).n
        self.rate = freq
        self.duty_u16(duty_u16)
    def freq(self, hz=None):
        if hz is None:
            return self.rate
        if hz <= 0:
            raise ValueError("Frequency must be positive")
        self.rate = hz
        self.duty_u16(self.duty)
    def duty_u16(self, value=None):
        if value is None:
            return self.duty
        if not 0 <= value <= 65535:
            raise ValueError("Duty must be 0 to 65535")
        self.duty = int(value)
        _lab.output(self.n, self.duty, self.rate)
    def deinit(self):
        self.duty_u16(0)

class machine:
    Pin, ADC, PWM = Pin, ADC, PWM
sys.modules["machine"] = machine
# The web port exposes a top-level await entry point instead of asyncio.run.
_lab_task = None
def _run(coro):
    global _lab_task
    _lab_task = coro
asyncio.run = _run
`;

let executeCell: ((index: number, code: string) => void) | undefined;
let components: Component[] = [];
const signals = new Map<number, { duty: number; hz: number }>();
let text = "",
  start = 0,
  last = 0;
const send = self.postMessage.bind(self);
function frame(force = false) {
  const now = performance.now();
  if (!force && now - last < 40) return;
  last = now;
  const values = components.map(({ kind, pins }) => {
    if (kind === "breadboard" || kind === "resistor" || kind === "button")
      return 0;
    const { duty, hz } = signals.get(pins[0]!) ?? { duty: 0, hz: 0 };
    if (kind === "buzzer")
      return pins[0] !== pins[1] && duty > 0 && duty < 65535 ? hz : 0;
    if (kind === "servo")
      return hz
        ? Math.round(
            Math.min(
              180,
              Math.max(0, ((((duty / 65535) * 1e6) / hz - 500) * 180) / 2000),
            ),
          )
        : 0;
    const percent = (pin: number) =>
      pin === 30
        ? 100
        : Math.round(((signals.get(pin)?.duty ?? 0) / 65535) * 100);
    const delta = percent(pins[0]!) - percent(pins[1] ?? 31);
    return kind === "motor" ? Math.abs(delta) : Math.max(0, delta);
  });
  send({ type: "frame", values, text, time: (now - start) / 1000 });
  text = "";
}
function log(...args: unknown[]) {
  if (text.length < 2048)
    text += args.map(String).join(" ").slice(0, 2048) + "\n";
  frame();
}
function moduleURL(source: string) {
  return URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
}
async function run(project: Project, runtime: string, wasm: ArrayBuffer) {
  components = project.components;
  start = performance.now();
  if (project.board === "javascript") {
    send({ type: "ready", info: "JavaScript" });
    console.log = console.warn = console.error = log;
    await import(moduleURL(project.code));
  } else {
    // Resolve the WebAssembly payload from memory. The frame has connect-src 'none'.
    globalThis.fetch = async () =>
      new Response(wasm, { headers: { "Content-Type": "application/wasm" } });
    const { loadMicroPython } = await import(moduleURL(runtime));
    const mp = await loadMicroPython({
      url: "micropython.wasm",
      stdout:
        project.board === "notebook"
          ? (line: string) => {
              if (text.length < 5000) text += line.slice(0, 5000) + "\n";
            }
          : log,
      stderr: log,
    });
    if (project.board === "notebook") {
      let plot: number[] = [];
      mp.registerJsModule("_chart", {
        show: (json: string) => {
          plot = JSON.parse(json);
        },
      });
      mp.runPython(
        "import _chart, json\ndef plot(values):\n    _chart.show(json.dumps(list(values)[:500]))",
      );
      executeCell = (index, source) => {
        text = "";
        plot = [];
        let error;
        try {
          mp.runPython(source);
        } catch (e) {
          error = String(e).slice(-2000);
        }
        send({ type: "cell", index, text, plot, error });
      };
      send({ type: "ready", info: "MicroPython · ulab" });
      return;
    }
    if (project.board === "pico") {
      mp.registerJsModule("_lab", {
        digital: (n: number) =>
          components.find((p) => p.kind === "button" && p.pins[0] === n)
            ?.value ?? Number(Boolean(signals.get(n)?.duty)),
        analog: (n: number) =>
          Math.round(
            ((components.find((p) => p.kind === "dial" && p.pins[0] === n)
              ?.value ?? 0) *
              65535) /
              100,
          ),
        output: (n: number, duty: number, hz: number) => {
          signals.set(n, { duty, hz });
          frame();
        },
      });
      mp.runPython(machine);
    }
    send({ type: "ready", info: "MicroPython" });
    const timer = setInterval(() => frame(), 50);
    await mp.runPythonAsync(project.code);
    if (project.board === "pico")
      await mp.runPythonAsync("if _lab_task is not None:\n    await _lab_task");
    clearInterval(timer);
  }
  frame(true);
  send({ type: "done" });
}
self.onmessage = ({ data }) => {
  if (data.components) components = data.components;
  if (data.cell) executeCell?.(data.cell.index, data.cell.source);
  if (data.project)
    void run(data.project, data.runtime, data.wasm).catch((e) =>
      send({ type: "error", text: String(e).slice(-2800) }),
    );
};
