// Executed only inside an opaque-origin sandbox. Python's JS bridge and user JS
// must never run in a worker belonging to the signed-in CommonLab origin.
import { languageOf } from "./languages.ts";
import type { Component, Project } from "./project";

const machine = `
import sys
import asyncio
import _lab

class Pin:
    IN, OUT, PULL_UP, PULL_DOWN = 0, 1, 2, 3
    def __init__(self, n, mode=None, pull=None, value=None):
        if not _lab.valid(n):
            raise ValueError("Choose an exposed GPIO number for this board")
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
        if not isinstance(pin, Pin) and 0 <= self.n < _lab.channels():
            self.n += _lab.first()
        if self.n not in range(_lab.first(), _lab.first() + _lab.channels()):
            raise ValueError("Choose an analog pin on this board")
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
  const language = languageOf(project);
  const uno = project.board === "uno";
  const hardware = uno || project.board === "pico";
  const valid = (n: number) =>
    Number.isInteger(n) &&
    n >= 0 &&
    (uno ? n < 20 : n <= 22 || (n >= 26 && n <= 28));
  const digital = (n: number) =>
    components.find((p) => p.kind === "button" && p.pins[0] === n)?.value ??
    Number(Boolean(signals.get(n)?.duty));
  const analog = (n: number) =>
    (components.find((p) => p.kind === "dial" && p.pins[0] === n)?.value ?? 0) /
    100;
  const output = (n: number, duty: number, hz: number) => {
    signals.set(n, { duty, hz });
    frame();
  };
  const distanceCm = (echo: number) => {
    const sonar = components.find(
      (c) => c.kind === "sonar" && c.pins[1] === echo,
    );
    if (!sonar) throw Error("No ultrasonic sensor connected to this echo pin.");
    return sonar.value;
  };
  if (language === "javascript" || language === "typescript") {
    let source = project.code;
    if (language === "typescript") {
      const { default: ts } = await import(
        moduleURL(runtime + "\nexport default ts;")
      );
      const result = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
        },
      });
      const issue = result.diagnostics?.find(
        (d: { category: number }) => d.category === ts.DiagnosticCategory.Error,
      );
      if (issue)
        throw Error(
          "TypeScript line " +
            ((issue.file?.getLineAndCharacterOfPosition(issue.start ?? 0)
              .line ?? 0) +
              1) +
            " · " +
            ts.flattenDiagnosticMessageText(issue.messageText, "\n"),
        );
      source = result.outputText;
    }
    const delay = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, Math.max(1, ms)));
    if (hardware) {
      const pin = (n: number) => {
        if (!valid(n))
          throw Error("Choose an exposed GPIO number for this board.");
        return n;
      };
      const pwm = (n: number, value: number, hz = 1000) => {
        if (
          !Number.isFinite(value) ||
          value < 0 ||
          value > 255 ||
          !Number.isFinite(hz) ||
          hz <= 0
        )
          throw Error("Use duty 0–255 and a positive frequency.");
        output(pin(n), Math.round(value * 257), hz);
      };
      Object.assign(globalThis, {
        HIGH: 1,
        LOW: 0,
        delay,
        pwm,
        distanceCm,
        ...(uno ? { A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19 } : {}),
        digitalWrite: (n: number, v: number) =>
          output(pin(n), v ? 65535 : 0, 0),
        digitalRead: (n: number) => digital(pin(n)),
        analogRead: (n: number) => {
          if (pin(n) < (uno ? 14 : 26))
            throw Error("Choose an analog pin on this board.");
          return Math.round(analog(n) * 1023);
        },
        analogWrite: (n: number, duty: number) => pwm(n, duty),
      });
    }
    send({
      type: "ready",
      info: language === "javascript" ? "JavaScript" : "TypeScript",
    });
    console.log = console.warn = console.error = log;
    const timer = setInterval(() => frame(), 50);
    await import(moduleURL(source));
    clearInterval(timer);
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
    if (hardware) {
      mp.registerJsModule("_lab", {
        valid,
        first: () => (uno ? 14 : 26),
        channels: () => (uno ? 6 : 3),
        digital,
        analog: (n: number) => Math.round(analog(n) * 65535),
        output,
        distanceCm,
      });
      mp.runPython(machine);
    }
    send({ type: "ready", info: "MicroPython" });
    const timer = setInterval(() => frame(), 50);
    await mp.runPythonAsync(project.code);
    if (hardware)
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
