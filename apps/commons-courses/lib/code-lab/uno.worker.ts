import {
  CPU,
  avrInstruction,
  AVRIOPort,
  portBConfig,
  portCConfig,
  portDConfig,
  AVRADC,
  adcConfig,
  AVRTimer,
  timer0Config,
  timer1Config,
  timer2Config,
  AVRUSART,
  usart0Config,
} from "avr8js";
import { compile } from "./avr-compiler";
import type { Component, Project } from "./project";

const hz = 16_000_000;
let components: Component[] = [];
let paused = false;
let started = false;
const received: number[] = [];

self.onmessage = async ({
  data,
}: {
  data: {
    serial?: number;
    project?: Project;
    components?: Component[];
    paused?: boolean;
  };
}) => {
  if (data.serial !== undefined && received.length < 32)
    received.push(data.serial);
  if (data.components) components = data.components;
  if (data.paused !== undefined) paused = data.paused;
  if (!data.project || started) return;
  started = true;
  components = data.project.components;
  try {
    const { words, flashBytes } = await compile(data.project.code);
    self.postMessage({
      type: "ready",
      info: "AVR GCC · " + flashBytes.toLocaleString() + " bytes",
    });
    simulate(new CPU(words));
  } catch (error) {
    self.postMessage({
      type: "error",
      text: String(error)
        .replace(/^.*did not produce.*\n/, "")
        .replaceAll("[cc1plus] ", "")
        .replaceAll("/build/HorangFirmware.cpp", "sketch.ino")
        .slice(-2800),
    });
  }
};

function simulate(cpu: CPU) {
  const d = new AVRIOPort(cpu, portDConfig),
    b = new AVRIOPort(cpu, portBConfig),
    c = new AVRIOPort(cpu, portCConfig);
  for (const timer of [timer0Config, timer1Config, timer2Config])
    new AVRTimer(cpu, timer);
  const adc = new AVRADC(cpu, adcConfig);
  const serial = new AVRUSART(cpu, usart0Config, hz);
  let text = "";
  serial.onByteTransmit = (byte) => {
    if (text.length < 2048) text += String.fromCharCode(byte);
  };
  function input(pin: number, high: boolean) {
    if (pin < 8) d.setPin(pin, high);
    else if (pin < 14) b.setPin(pin - 8, high);
    else c.setPin(pin - 14, high);
  }
  // Integrate high time across a display frame so that PWM is not sampled as a single bit.
  const signals = Array.from({ length: 20 }, () => ({
    high: false,
    last: 0,
    highTime: 0,
    period: 0,
    width: 0,
    rise: 0,
  }));
  for (const [port, base] of [
    [d, 0],
    [b, 8],
    [c, 14],
  ] as const) {
    port.addListener((value, old) => {
      for (let bit = 0; bit < (base === 0 ? 8 : 6); bit++) {
        if (!((value ^ old) & (1 << bit))) continue;
        const pin = base + bit,
          s = signals[pin],
          t = cpu.cycles;
        if (s.high) s.highTime += t - s.last;
        s.last = t;
        s.high = Boolean(value & (1 << bit));
        if (s.high) {
          s.period = t - s.rise;
          s.rise = t;
        } else {
          s.width = t - s.rise;
          for (const part of components) {
            if (
              part.kind !== "sonar" ||
              part.pins[0] !== pin ||
              s.width < 9 * 16
            )
              continue;
            const echo = part.pins[1]!;
            cpu.addClockEvent(() => input(echo, true), 16 * 200);
            cpu.addClockEvent(
              () => input(echo, false),
              16 * (200 + part.value * 58),
            );
          }
        }
      }
    });
  }
  let previous = 0;
  const frame = () => {
    const start = performance.now();
    if (!paused) {
      for (const part of components) {
        const n = part.pins[0]!;
        if (part.kind === "button" && n != null) input(n, Boolean(part.value));
        if (part.kind === "dial") adc.channelValues[n - 14] = part.value / 20;
      }
      if (received.length && serial.writeByte(received[0])) received.shift();
      const end = cpu.cycles + hz / 30;
      while (cpu.cycles < end) {
        avrInstruction(cpu);
        cpu.tick();
      }
      const t = cpu.cycles;
      const values = components.map(({ kind, pins, servoProfile }) => {
        if (
          kind === "supply" ||
          kind === "resistor" ||
          kind === "breadboard" ||
          kind === "button"
        )
          return 0;
        function duty(n: number) {
          if (n === 30) return 100;
          const sig = signals[n];
          if (!sig) return 0;
          return Math.round(
            (100 * (sig.highTime + (sig.high ? t - sig.last : 0))) /
              (t - previous),
          );
        }
        const s = signals[pins[0]!];
        const reference = pins[1] ?? 31;
        if (kind === "buzzer" && (!s || pins[0] === reference)) return 0;
        if (kind === "servo" && servoProfile === "fs90") {
          // FS90 is centred at 1500 us, 10 us per degree. A detached
          // output has no pose measurement. Return to the design datum.
          if (!s?.width || t - s.rise > hz / 12) return 90;
          return Math.round(
            Math.max(30, Math.min(150, 90 + (s.width / 16 - 1500) / 10)),
          );
        }
        if (kind === "servo")
          return Math.round(
            Math.max(0, Math.min(180, ((s.width / 16 - 544) * 180) / 1856)),
          );
        if (kind === "buzzer")
          return s.period && t - s.rise < Math.max(hz / 25, s.period * 2)
            ? Math.round(hz / s.period)
            : 0;
        const delta = duty(pins[0]!) - duty(reference);
        return kind === "motor" ? Math.abs(delta) : Math.max(0, delta);
      });
      for (const s of signals) {
        s.highTime = 0;
        s.last = t;
      }
      previous = t;
      self.postMessage({ type: "frame", text, values, time: t / hz });
      text = "";
    }
    setTimeout(frame, Math.max(1, 1000 / 30 - (performance.now() - start)));
  };
  frame();
}
