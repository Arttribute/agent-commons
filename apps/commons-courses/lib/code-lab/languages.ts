import type { Board, Project } from "./project.ts";

export const languages = ["cpp", "python", "javascript", "typescript"] as const;
export type Language = (typeof languages)[number];
export const languageInfo = {
  cpp: { name: "Arduino C++", file: "sketch.ino" },
  python: { name: "MicroPython", file: "main.py" },
  javascript: { name: "JavaScript", file: "main.js" },
  typescript: { name: "TypeScript", file: "main.ts" },
};
export function choices(board: Board): readonly Language[] {
  if (board === "uno") return languages;
  if (["pico", "python", "javascript"].includes(board))
    return languages.slice(1);
  return [];
}
export function languageOf(p: { board: Board; language?: Language }): Language {
  return (
    p.language ??
    (p.board === "uno"
      ? "cpp"
      : p.board === "javascript"
        ? "javascript"
        : "python")
  );
}
export function usesAVR(p: { board: Board; language?: Language }) {
  return p.board === "uno" && languageOf(p) === "cpp";
}

function example(p: Project, language: Language) {
  const hardware = p.board === "uno" || p.board === "pico";
  const n =
    p.components.find((c) => c.kind === "led" && c.pins[0] != null)?.pins[0] ??
    (p.board === "uno" ? 13 : 15);
  if (language === "cpp")
    return (
      "void setup() { pinMode(" +
      n +
      ", OUTPUT); }\nvoid loop() {\n  digitalWrite(" +
      n +
      ", HIGH);\n  delay(500);\n  digitalWrite(" +
      n +
      ", LOW);\n  delay(500);\n}\n"
    );
  if (language === "python")
    return hardware
      ? "from machine import Pin\nimport asyncio\n\nled = Pin(" +
          n +
          ", Pin.OUT)\nasync def blink():\n    while True:\n        led.toggle()\n        print(led.value())\n        await asyncio.sleep(0.5)\n\nasyncio.run(blink())\n"
      : "for i in range(5):\n    print(i * i)\n";
  const typed = language === "typescript" ? ": number" : "";
  return hardware
    ? "const led" +
        typed +
        " = " +
        n +
        ";\nwhile (true) {\n  digitalWrite(led, HIGH);\n  await delay(500);\n  digitalWrite(led, LOW);\n  await delay(500);\n}\n"
    : "function square(n" +
        typed +
        ")" +
        typed +
        " { return n * n; }\nfor (let i = 0; i < 5; i++) console.log(square(i));\n";
}
export function switchLanguage(p: Project, language: Language): Project {
  const from = languageOf(p);
  if (!choices(p.board).includes(language) || language === from) return p;
  const programs = {
    ...p.programs,
    [from]: { code: p.code, blocks: p.blocks },
  };
  const saved = programs[language];
  delete programs[language];
  return {
    ...p,
    language,
    programs,
    blocks: saved?.blocks,
    code: saved?.code ?? example(p, language),
  };
}
export function languageHelp(p: Project) {
  const lang = languageOf(p);
  if (lang === "cpp")
    return "AVR GCC compiles C++ for the Uno. Text and blocks share one program.";
  const ts =
    lang === "typescript"
      ? "TypeScript is transpiled without type checking. "
      : "";
  if (p.board === "pico" || p.board === "uno")
    return lang === "python"
      ? "Simulated machine.Pin, ADC and PWM. Use asyncio.sleep in loops. " +
          (p.board === "uno"
            ? "Use D0–D13 as 0–13 and A0–A5 as 14–19."
            : "Use GPIO numbers.")
      : ts +
          "Virtual pins · digitalRead(pin), digitalWrite(pin, HIGH | LOW), analogRead(pin) 0–1023, analogWrite(pin, duty) 0–255, pwm(pin, duty, Hz), distanceCm(echoPin). Use await delay(ms) in loops. " +
          (p.board === "uno" ? "Use 0–13 or A0–A5." : "Use GPIO numbers.");
  return lang === "python"
    ? "MicroPython runs locally without pip or network access."
    : ts + "Use console.log to print. Code runs in an isolated browser worker.";
}
