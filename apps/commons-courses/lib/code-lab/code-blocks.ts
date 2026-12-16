import type { Language } from "./languages.ts";
import {
  generateSketch,
  type Block,
  type Board,
  type Project,
} from "./project.ts";

export type Syntax = Language | "game" | "web";
export type Category =
  | "Start"
  | "Control"
  | "Output"
  | "Input"
  | "Values"
  | "Motion"
  | "Looks"
  | "Page"
  | "Code";
type Kind =
  | "number"
  | "pin"
  | "text"
  | "color"
  | "level"
  | "mode"
  | "read"
  | "html";
type Slot = [name: string, kind?: Kind, min?: number, max?: number];
export type Field = {
  name: string;
  kind: Kind;
  value: string;
  start: number;
  end: number;
  min?: number;
  max?: number;
};
export type CodeCard = {
  line: number;
  last: number;
  indent: number;
  category: Category;
  label: string;
  fields: Field[];
  action: boolean;
};
type Rule = [
  pattern: RegExp,
  category: Category,
  label: string,
  slots?: Slot[],
  fixed?: boolean,
];
const pin: Slot = ["Pin", "pin"];
const value: Slot = ["Value"];
const name: Slot = ["Variable", "read"];
const message: Slot = ["Message", "text"];
const level: Slot = ["State", "level"];
const color: Slot = ["Color", "color"];
const time: Slot = ["Wait (ms)", "number", 0, 60000];
const x: Slot = ["Horizontal position"];
const y: Slot = ["Vertical position"];

// prettier-ignore
const electronics: Rule[] = [
  [/^if\s*\(digitalRead\((\d+)\)\s*==\s*(HIGH|LOW)\)\s*\{$/,"Control","If {0} is {1}",[pin,level],true],
  [/^for\s*\(int (\w+) = 0; \1 < (\d+); \1 \+= (\d+)\) \{$/,"Control","Count {0} from 0 to below {1} by {2}",[name,["Stop before","number",1,30000],["Step","number",1,1000]],true],
  [/^int (\w+) = min\((\d+), (\d+) - abs\(\3 - (\w+)\)\);$/,"Values","Raise then lower {0} · peak {2}° · limit {1}° · follow {3}",[name,["Angle limit","number",0,180],["Peak","read"],["Counter","read"]]],
  [/^digitalWrite\((\d+), (\w+) > (\d+)\);$/,"Output","Turn {0} on when {1} exceeds {2}",[pin,name,["Threshold"]]],
  [/^void\s+setup\s*\(\s*\)\s*\{$/,"Start","On start"],
  [/^void\s+loop\s*\(\s*\)\s*\{$/,"Start","Forever"],
  [/^Serial\.begin\((\d+)\);$/,"Output","Open the monitor at {0} baud",[["Baud","number",1,1000000]]],
  [/^pinMode\(\s*(\d+|A\d|LED_BUILTIN)\s*,\s*(OUTPUT|INPUT|INPUT_PULLUP)\s*\);$/,"Input","Use {0} as {1}",[pin,["Use pin as","mode"]]],
  [/^digitalWrite\(\s*(\d+|A\d|LED_BUILTIN)\s*,\s*(HIGH|LOW)\s*\);?$/,"Output","Turn {0} {1}",[pin,level]],
  [/^digitalWrite\(\s*(\w+)\s*,\s*(HIGH|LOW)\s*\);?$/,"Output","Turn {0} {1}",[name,level]],
  [/^digitalWrite\(\s*(\d+)\s*,\s*(.+)\);?$/,"Output","Turn on {0} when {1}",[pin,["Condition","read"]]],
  [/^analogWrite\(\s*(\d+)\s*,\s*(\d+)\s*\);?$/,"Output","Set power on {0} to {1} / 255",[pin,["Power","number",0,255]]],
  [/^analogWrite\(\s*(\d+)\s*,\s*(\w+)\s*\);?$/,"Output","Set power on {0} to {1}",[pin,name]],
  [/^(?:await\s+)?delay\(\s*(\d+)\s*\);?$/,"Control","Wait {0} milliseconds",[time]],
  [/^delayMicroseconds\((\d+)\);$/,"Control","Wait {0} microseconds",[["Microseconds","number",0,16000]]],
  [/^tone\(\s*(\d+)\s*,\s*(\d+)\s*\);$/,"Output","Play {1} Hz on {0}",[pin,["Pitch","number",31,60000]]],
  [/^noTone\(\s*(\d+)\s*\);$/,"Output","Silence {0}",[pin]],
  [/^Serial\.println\((analogRead|digitalRead)\((\d+|A\d)\)\);$/,"Input","Show {0} from {1}",[["Reading","read"],pin]],
  [/^(?:(?:int|long|const|let|auto)\s+)?(\w+)\s*=\s*(digitalRead|analogRead|distanceCm)\((\d+|A\d)\);?$/,"Input","Save {1} from {2} as {0}",[name,["Reading","read"],pin]],
  [/^(\w+)\.attach\((\d+)\);$/,"Output","Connect {0} servo to {1}",[name,pin]],
  [/^(\w+)\.write\((\d+)\);$/,"Output","Rotate {0} to {1}°",[name,["Angle","number",0,180]]],
  [/^(\w+)\.write\((\w+)\);$/,"Output","Set {0} to angle {1}",[name,["Angle","read"]]],
  [/^Servo\s+(\w+);$/,"Values","Use a servo called {0}",[name]],
  [/^(\w+)\s*=\s*(PWM|ADC)\(Pin\((\d+)\)\)$/,"Input","Connect {0} to {2} for {1}",[name,["Signal","read"],pin]],
  [/^(\w+)\s*=\s*Pin\((\d+),\s*Pin\.(IN|OUT)(?:,\s*Pin\.PULL_\w+)?\)$/,"Input","Use {1} as {2} called {0}",[name,pin,["Direction","read"]]],
  [/^(\w+)\.toggle\(\)$/,"Output","Switch {0} on or off",[name]],
  [/^(\w+)\.value\(([01])\)$/,"Output","Turn {0} {1}",[name,["State","level"]]],
  [/^(\w+)\.freq\((\d+)\)$/,"Output","Set {0} frequency to {1} Hz",[name,["Frequency","number",1,60000]]],
  [/^(\w+)\.duty_u16\((\d+)\)$/,"Output","Set {0} power to {1} / 65535",[name,["Power","number",0,65535]]],
  [/^(\w+)\.duty_u16\((\w+)\)$/,"Output","Set {0} power to {1}",[name,["Power","read"]]],
  [/^(\w+)\s*=\s*(\w+)\.(?:read_u16|value)\(\)$/,"Input","Read {1} into {0}",[name,["Sensor","read"]]],
  [/^await\s+asyncio\.sleep\((\d*\.?\d+)\)$/,"Control","Wait {0} seconds",[["Seconds","number",0,60]]],
  [/^asyncio\.run\((\w+)\(\)\)$/,"Control","Start {0}",[name],true],
];

// prettier-ignore
const basic: Rule[] = [
  [/^return (\w+) <= (\d+) \? "([^"\\]+)" : "([^"\\]+)";$/,"Control","If {0} is at most {1}, choose {2} otherwise {3}",[name,["Threshold"],["First choice","text"],["Other choice","text"]],true],
  [/^pass$/,"Control","Do nothing",[],true],
  [/^if\s+(?:\()?(\w+)\s*([<>]=?|==|!=)\s*(-?[\d.]+)(?:\)\s*\{|:)$/,"Control","If {0} {1} {2}",[name,["Comparison","read"],["Threshold"]],true],
  [/^plot\(\[([\d., ]+)\]\)$/,"Output","Plot {0}",[["Numbers","read"]]],
  [/^(?:console\.log|print)\((\w+)\.value\(\)\);?$/,"Output","Show the state of {0}",[name]],
  [/^print\(Pin\((\d+), Pin.IN\).value\(\)\)$/,"Input","Show the button on {0}",[pin]],
  [/^while\s*(?:True:|\(true\)\s*\{)$/,"Start","Forever"],
  [/^(?:async\s+)?(?:function|def)\s+(\w+)\(([^)]*)\)(?:\s*:\s*\w+)?\s*[:{]$/,"Start","When {0} runs",[["Function","read"]]],
  [/^for\s+(\w+)\s+in\s+range\((\d+)\):$/,"Control","Repeat {1} times with {0}",[name,["Repetitions","number",0,100000]],true],
  [/^for\s*\((?:let|int)\s+(\w+)\s*=\s*0;\s*\1\s*<\s*(\d+);\s*\1\+\+\)\s*\{$/,"Control","Repeat {1} times with {0}",[name,["Repetitions","number",0,100000]],true],
  [/^for\s*(?:\((.+)\)\s*\{|(.+):)$/,"Control","Repeat for each step",[],true],
  [/^if\s*\((.+)\)\s*\{$/,"Control","If {0}",[["Condition","read"]],true],
  [/^if\s+(.+):$/,"Control","If {0}",[["Condition","read"]],true],
  [/^(?:}\s*)?else\s*[:{]$/,"Control","Otherwise",[],true],
  [/^(?:console\.log|Serial\.print(?:ln)?|print)\(\s*"([^"\\]*)"\s*\);?$/,"Output","Show {0}",[message]],
  [/^(?:console\.log|Serial\.print(?:ln)?|print)\(\s*(-?\d+(?:\.\d+)?)\s*\);?$/,"Output","Show {0}",[value]],
  [/^(?:console\.log|Serial\.print(?:ln)?|print|plot)\(([^;]+)\);?$/,"Output","Display {0}",[["Result","read"]]],
  [/^(?:(?:let|const|var|int|long|float|double)\s+)?([a-zA-Z_]\w*)(?:\s*:\s*number)?\s*=\s*(-?\d*\.?\d+);?$/,"Values","Set {0} to {1}",[name,value]],
  [/^(\w+)\s*\+=\s*(-?\d*\.?\d+);?$/,"Values","Change {0} by {1}",[name,["Amount"]]],
  [/^(\w+)\+\+;?$/,"Values","Add one to {0}",[name]],
  [/^(?:(?:let|const|var|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*"([^"\\]*)";?$/,"Values","Set {0} to {1}",[name,message]],
  [/^(?:(?:let|const|var|int|long|float|double)\s+)?([a-zA-Z_]\w*)\s*=\s*([^=;][^;]*);?$/,"Values","Set {0} to {1}",[name,["Calculation","read"]]],
  [/^return\s+(.+?);?$/,"Control","Give back {0}",[["Result","read"]]],
  [/^(?:from\s+[\w.]+\s+)?import\s+(.+)$/,"Start","Load {0}",[["Library","read"]]],
  [/^#include\s*<(.+)>$/,"Start","Load {0}",[["Library","read"]]],
  [/^(?:\/\/|#)\s*(.+)$/,"Code","Note · {0}",[["Note","read"]],true],
];

// prettier-ignore
const visuals: Rule[] = [
  [/^let x,y,goal,score,missed,last=0;$/,"Values","Track position, points, misses and time",[],true],
  [/^const dt=Math\.min\(.+\);last=t;$/,"Motion","Measure time since the last frame",[],true],
  [/^x=Math\.max\((\d+),Math\.min\((\d+),x\)\);y=Math\.max\((\d+),Math\.min\((\d+),y\)\);$/,"Motion","Stay between {0} and {1} across, {2} and {3} down",[["Left edge"],["Right edge"],["Top edge"],["Bottom edge"]],true],
  [/^<style\b/,"Page","Page design",[],true],
  [/^.*?<canvas\b[^>]*width="(\d+)"\s+height="(\d+)"/,"Page","Canvas · {0} × {1} pixels",[["Width","number",1,4096],["Height","number",1,4096]],true],
  [/^(?:let|const|var)\s+\w+\s*=\s*document\.(?:getElementById|querySelector)\([^)]+\).*getContext\(["']2d["']\).*$/,"Start","Set up drawing on the canvas",[],true],
  [/^(?:let|const|var)\s+\w+\s*=\s*\w+\.getContext\(["']2d["']\);?$/,"Start","Start drawing",[],true],
  [/^document\.getElementById\("(\w+)"\)\.textContent\s*=\s*lab.title;?$/,"Page","Use the project name for {0}",[name],true],
  [/^document\.getElementById\("(\w+)"\)\.onclick=\(\)=>\w+.style.background=\["(#[\da-f]{6})","(#[\da-f]{6})","(#[\da-f]{6})"\].+;/i,"Page","Click {0} to cycle {1} {2} {3}",[name,color,color,color],true],
  [/^lab\.draw\(\s*\w+,\s*(-?\d+),\s*(-?\d+),\s*(\d+)(?:,\s*[^;]+)?\);?$/,"Looks","Draw artwork at {0}, {1} · size {2}",[x,y,["Character size","number",1,2400]]],
  [/^ctx\.fillStyle="(#[\da-f]{6})";ctx\.shadowColor="(#[\da-f]{6})";ctx\.shadowBlur=(\d+);ctx\.beginPath\(\);$/i,"Looks","Paint {0} with a {1} glow of {2}",[color,color,["Glow","number",0,80]],true],
  [/^ctx\.clearRect\([^;]+\);ctx\.fillStyle="(#[\da-f]{6})";$/i,"Looks","Clear the frame and paint with {0}",[color],true],
  [/^document\.getElementById\("points"\)\.textContent=score\+"([^"]*)"\+missed\+"([^"]*)";$/,"Looks","Show points {0} and misses {1}",[message,message],true],
  [/^function\s+(?:tick|update|animate|draw|show|gameLoop|loop|frame)\([^)]*\)\s*\{$/,"Start","Every frame"],
  [/^function\s+reset\(\)\s*\{$/,"Start","When the game restarts"],
  [/^function spawn\(\)\{goal=\{x:(\d+)\+(\d+)\*Math.random\(\),y:(\d+)\}\}$/,"Start","Drop star at height {2} · left margin {0} · range {1}",[["Left margin"],["Range"],["Starting height"]]],
  [/^function reset\(\)\{x=(\d+);y=(\d+);score=missed=(\d+);spawn\(\)\}$/,"Start","Restart at {0}, {1} with {2} points",[x,y,["Starting score"]]],
  [/^([xy])\s*\+=\s*dt\s*\*\s*(\d+)\s*\*\s*\(keys\.has\("(\w+)"\)\s*-\s*keys\.has\("(\w+)"\)\);?$/,"Motion","Move {0} at {1} px/s · {2} / {3}",[["Direction","read"],["Speed","number",0,3000],["Key","read"],["Key","read"]]],
  [/^goal\.y\s*\+=\s*dt\s*\*\s*\((\d+)\s*\+\s*score\s*\*\s*(\d+)\);?$/,"Motion","Star falls at {0} px/s + {1} each catch",[["Star speed","number",0,3000],["Speed gain","number",0,100]]],
  [/^if\s*\(Math.hypot\(goal.x-x,goal.y-y\)\s*<\s*(\d+)\)\{score\+\+;spawn\(\)\}$/,"Control","Within {0} px · add a point and drop another star",[["Catch distance","number",1,800]]],
  [/^if\s*\(goal.y>(\d+)\)\{missed\+\+;spawn\(\)\}$/,"Control","Below {0} px · count a miss and drop a star",[["Miss height","number",1,1000]]],
  [/^lab\.draw\(\s*\w+,\s*([^,]+),\s*([^,]+),\s*(\d+)(?:,\s*.+)?\);?$/,"Looks","Draw my character at {0}, {1} · size {2}",[["X","read"],["Y","read"],["Character size","number",1,2400]]],
  [/^(\w+(?:\.\w+)?)\s*([+-])=\s*(\d*\.?\d+)(\s*\*\s*dt)?;?$/,"Motion","Move {0} {1} {2}",[name,["Direction","read"],["Distance"]]],
  [/^if\s*\(keys\.has\("(\w+)"\)\)\s*(\w+)\s*\+=\s*(-?\d+);$/,"Input","When {0} is held, change {1} by {2}",[["Key","text"],name,["Distance"]]],
  [/^\w+\.fillRect\(\s*(-?\d+),\s*(-?\d+),\s*(\d+),\s*(\d+)\);?$/,"Looks","Rectangle at {0}, {1} · {2} × {3}",[x,y,["Width"],["Height"]]],
  [/^\w+\.fillText\("([^"\\]*)",\s*(-?\d+),\s*(-?\d+)\);?$/,"Looks","Write {0} at {1}, {2}",[message,x,y]],
  [/^\w+\.fillStyle\s*=\s*"(#[a-fA-F\d]{6})";?$/,"Looks","Paint with {0}",[color]],
  [/^\w+\.clearRect\([^;]+\);?$/,"Looks","Clear the previous frame"],
  [/^requestAnimationFrame\((\w+)\);?$/,"Control","Schedule {0} for the next frame",[["Function","read"]],true],
  [/^document.getElementById\("(\w+)"\).textContent\s*=\s*"([^"\\]*)";?$/,"Page","Set {0} text to {1}",[name,message]],
  [/^.*?<(h[1-6]|button|p|strong|small|nav|title)(?:\s[^>]+)?>([^<>]*)<\/\1>/i,"Page","{0} · {1}",[["Element","read"],["Text","html"]],true],
];

// Ranges refer to the original line. A block only splices its own captured
// value. Program text, including comments and unfamiliar syntax, stays intact.
const boardRules = [...electronics, ...basic];
const pageRules = [...visuals, ...basic];
const indices = new Map<RegExp, RegExp>();
function matchCard(
  raw: string,
  line: number,
  rules: Rule[],
  indent: number,
): CodeCard | undefined {
  const code = raw.trim();
  if (code.length > 1000) return;
  for (const [pattern, category, label, slots = [], fixed] of rules) {
    let re = indices.get(pattern);
    if (!re) {
      re = new RegExp(pattern.source, pattern.flags + "d");
      indices.set(pattern, re);
    }
    const m = re.exec(code);
    if (!m) continue;
    const offset = raw.length - raw.trimStart().length;
    const fields = slots.map(([name, kind = "number", min, max], i) => {
      const [a, b] = m.indices![i + 1];
      return {
        name,
        kind,
        value: m[i + 1],
        start: offset + a,
        end: offset + b,
        min,
        max,
      };
    });
    return {
      line,
      last: line,
      indent,
      category,
      label,
      fields,
      action: category !== "Start" && !fixed,
    };
  }
}
export function codeCards(source: string, syntax: Syntax) {
  const lines = source.split("\n");
  const page = syntax === "web" || syntax === "game";
  const cards: CodeCard[] = [];
  let comment = "";
  let style = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      text = raw.trim();
    if (!text) continue;
    const indent = raw.length - raw.trimStart().length;
    if (cards.length >= 400) {
      cards.push({
        line: i,
        last: lines.length - 1,
        indent,
        category: "Code",
        label: "More source",
        fields: [],
        action: false,
      });
      break;
    }
    if (page && style) {
      cards.at(-1)!.last = i;
      if (text.includes("</style>")) style = false;
      continue;
    }
    if (page && /^<style\b/.test(text) && !text.includes("</style>"))
      style = true;
    // Preserve multi-line comments, template literals and docstrings as
    // custom source even when an example inside looks like a real action.
    const opening =
      syntax === "python" ? /"""|'''/.exec(text) : /\/\*|<!--|`/.exec(text);
    const hidden = !!(comment || opening);
    if (comment) {
      if (text.includes(comment)) comment = "";
    } else if (opening) {
      const marker = opening[0];
      const close = marker === "/*" ? "*/" : marker === "<!--" ? "-->" : marker;
      if (!text.slice(opening.index + marker.length).includes(close))
        comment = close;
    }
    const card = hidden
      ? undefined
      : matchCard(raw, i, page ? pageRules : boardRules, indent);
    if (card) cards.push(card);
    else if (!hidden && /^(?:\}\s*;?|<\/?script>)$/.test(text)) continue;
    else {
      const last = cards.at(-1);
      if (last?.label === "Custom code" && last.last === i - 1) last.last = i;
      else
        cards.push({
          line: i,
          last: i,
          category: "Code",
          label: "Custom code",
          fields: [],
          action: false,
          indent,
        });
    }
  }
  return cards;
}

export function editSlot(
  source: string,
  card: CodeCard,
  field: Field,
  value: string,
) {
  const lines = source.split("\n"),
    raw = lines[card.line];
  if (
    !raw ||
    field.kind === "read" ||
    raw.slice(field.start, field.end) !== field.value ||
    value === field.value
  )
    return source;
  switch (field.kind) {
    case "number": {
      if (
        !/^-?(?:\d+\.?\d*|\.\d+)$/.test(value) ||
        !Number.isFinite(Number(value)) ||
        Math.abs(Number(value)) > 10000000
      )
        return source;
      if (
        (field.min !== undefined && +value < field.min) ||
        (field.max !== undefined && +value > field.max)
      )
        return source;
      if (
        field.min !== undefined &&
        field.name !== "Seconds" &&
        !Number.isInteger(+value)
      )
        return source;
      value = String(+value);
      if (value.includes("e")) return source;
      break;
    }
    case "level":
      if (!(field.value.length === 1 ? /^[01]$/ : /^(HIGH|LOW)$/).test(value))
        return source;
      break;
    case "mode":
      if (!/^(INPUT|INPUT_PULLUP|OUTPUT)$/.test(value)) return source;
      break;
    case "pin":
      if (!/^(?:[0-9]|[12]\d|A[0-5]|LED_BUILTIN)$/.test(value)) return source;
      break;
    case "color":
      if (!/^#[a-f\d]{6}$/i.test(value)) return source;
      break;
    case "text":
      if (/["\\\r\n<>]/.test(value)) return source;
      break;
    case "html":
      if (/[<>\r\n]/.test(value)) return source;
      break;
  }
  lines[card.line] = raw.slice(0, field.start) + value + raw.slice(field.end);
  return lines.join("\n");
}

// Existing Uno lessons also save a compact loop. Only regenerate its derived
// pin setup while editing that exact loop through blocks.
function readLoop(line: string): Block | undefined {
  let m = /^digitalWrite\((\d+), (HIGH|LOW)\);$/.exec(line);
  if (m)
    return {
      action: m[2] === "HIGH" ? "high" : "low",
      pin: +m[1],
      value: +(m[2] === "HIGH"),
    };
  m = /^(tone|analogWrite)\((\d+), (\d+)\);$/.exec(line);
  if (m)
    return {
      action: m[1] === "tone" ? "tone" : "pwm",
      pin: +m[2],
      value: +m[3],
    };
  m = /^(delay|Serial\.println|noTone)\((\d+)\);$/.exec(line);
  if (m)
    return m[1] === "noTone"
      ? { action: "quiet", value: 0, pin: +m[2] }
      : { action: m[1] === "delay" ? "wait" : "print", pin: 13, value: +m[2] };
  m = /^Serial\.println\((?:digital|analog)Read\((\d+)\)\);$/.exec(line);
  if (m) return { action: "read", pin: +m[1], value: 0 };
}
export function withCode(
  project: Project,
  code: string,
  viaBlocks = false,
): Project {
  let blocks: Block[] | undefined;
  if (
    project.board === "uno" &&
    (!project.language || project.language === "cpp")
  ) {
    const split = "\nvoid loop() {\n";
    const [setup, body] = code.split(split);
    if (body && body.endsWith("\n}\n")) {
      const parsed = body
        .slice(0, -3)
        .split("\n")
        .filter((s) => s.trim())
        .map((s) => readLoop(s.trim()));
      if (
        parsed.length <= 60 &&
        parsed.every((b): b is Block => !!b && b.pin <= 19 && b.value <= 60000)
      ) {
        const generated = generateSketch(parsed);
        const sameLoop = generated.split(split)[1] === body;
        if (
          code === generated ||
          (viaBlocks &&
            project.blocks &&
            sameLoop &&
            setup === project.code.split(split)[0])
        ) {
          code = generated;
          blocks = parsed;
        }
      }
    }
  }
  return { ...project, code, blocks };
}

export type Recipe = {
  category: Category;
  title: string;
  code: string;
  place?: "setup" | "page" | "end" | "frame" | "main";
};
export function recipes(
  syntax: Syntax,
  board: Board | undefined,
  source: string,
): Recipe[] {
  const page = syntax === "game" || syntax === "web",
    py = syntax === "python",
    cpp = syntax === "cpp";
  const list: Recipe[] = [];
  function add(
    category: Category,
    title: string,
    code: string,
    place?: Recipe["place"],
  ) {
    list.push({ category, title, code, place });
  }
  if (page) {
    if (/\bctx\s*=\s*[\w.]+\.getContext\(/.test(source)) {
      add(
        "Looks",
        "Draw my character",
        "lab.draw(ctx, 240, 180, 96);",
        "frame",
      );
      add("Looks", "Choose paint", 'ctx.fillStyle = "#22aa88";', "frame");
      add(
        "Looks",
        "Draw a rectangle",
        "ctx.fillRect(80, 80, 120, 60);",
        "frame",
      );
      add(
        "Looks",
        "Write a message",
        'ctx.fillText("Hello!", 80, 60);',
        "frame",
      );
    }
    if (/\bkeys\.has\(/.test(source) && /\bx\b/.test(source))
      add("Input", "Move with a key", 'if (keys.has("a")) x += -3;', "frame");
    if (/(?:\blet\s+|\bvar\s+|,)\s*score\b/.test(source))
      add("Values", "Change score", "score += 1;", "frame");
    if (/\bx\s*[+\-]=/.test(source))
      add("Motion", "Move sideways", "x += 1;", "frame");
    if (/\by\s*[+\-]=/.test(source))
      add("Motion", "Move vertically", "y += 1;", "frame");
    add("Page", "Add a heading", "<h2>My heading</h2>", "page");
    add("Page", "Add a paragraph", "<p>My story</p>", "page");
    if (/id="title"/.test(source))
      add(
        "Page",
        "Change the title",
        'document.getElementById("title").textContent = "Hello!";',
        "end",
      );
  } else if (cpp) {
    add("Output", "Turn LED on", "digitalWrite(13, HIGH);");
    add("Output", "Turn LED off", "digitalWrite(13, LOW);");
    add("Output", "Set brightness", "analogWrite(9, 128);");
    add("Output", "Play a sound", "tone(3, 440);");
    add("Output", "Stop sound", "noTone(3);");
    add("Output", "Show a number", "Serial.println(1);");
    add("Output", "Show a message", 'Serial.println("Hello!");');
    add("Input", "Read a button", "Serial.println(digitalRead(2));");
    add("Input", "Read a dial", "Serial.println(analogRead(14));");
    add("Input", "Set pin direction", "pinMode(8, OUTPUT);", "setup");
    add("Control", "Wait", "delay(500);");
    add(
      "Control",
      "Make a decision",
      "if (digitalRead(2) == HIGH) {\n  digitalWrite(13, HIGH);\n}",
    );
    add(
      "Control",
      "Repeat",
      "for (int i = 0; i < 3; i++) {\n  Serial.println(i);\n}",
    );
    const servo = source.match(/^\s*Servo\s+(\w+);/m);
    if (servo) add("Output", "Rotate servo", servo[1] + ".write(90);");
  } else {
    const device = board === "uno" || board === "pico";
    const n = board === "pico" ? 15 : 13;
    if (device && py) {
      const haveLed = /^led\s*=\s*Pin\(/m.test(source);
      if (!haveLed)
        add(
          "Output",
          "Set up an LED",
          (/(?:from machine import [^\n]*\bPin\b)/.test(source)
            ? ""
            : "from machine import Pin\n") +
            "led = Pin(" +
            n +
            ", Pin.OUT)",
          "setup",
        );
      else {
        add("Output", "Turn LED on", "led.value(1)");
        add("Output", "Turn LED off", "led.value(0)");
        add("Output", "Toggle LED", "led.toggle()");
      }
      if (/from machine import [^\n]*\bPin\b/.test(source))
        add("Input", "Read a button", "print(Pin(2, Pin.IN).value())");
      if (/async def/.test(source))
        add("Control", "Wait", "await asyncio.sleep(0.5)");
    } else if (device) {
      add("Output", "Turn LED on", "digitalWrite(" + n + ", HIGH);");
      add("Output", "Turn LED off", "digitalWrite(" + n + ", LOW);");
      add("Control", "Wait", "await delay(500);");
      add("Input", "Read a button", "console.log(digitalRead(2));");
      add("Output", "Set brightness", "analogWrite(" + n + ", 128);");
    }
    add(
      "Output",
      "Show a message",
      py ? 'print("Hello!")' : 'console.log("Hello!");',
    );
    add("Output", "Show a number", py ? "print(1)" : "console.log(1);");
    add(
      "Control",
      "Repeat",
      py
        ? "for i in range(3):\n    print(i)"
        : "for (let i = 0; i < 3; i++) {\n  console.log(i);\n}",
    );
    add(
      "Control",
      "Make a decision",
      py
        ? 'if 1 < 2:\n    print("Yes")'
        : 'if (1 < 2) {\n  console.log("Yes");\n}',
    );
    if (syntax === "python" && board === "notebook")
      add("Output", "Plot numbers", "plot([1, 3, 2, 5])");
  }
  if (!page) {
    if (!/\bpoints\s*=/.test(source))
      add(
        "Values",
        "Create a number",
        py ? "points = 0" : cpp ? "int points = 0;" : "let points = 0;",
        "setup",
      );
    else
      add(
        "Values",
        "Add to a number",
        py ? "points += 1" : cpp ? "points = points + 1;" : "points += 1;",
      );
  }
  return list;
}

// Insert a whole statement at a known boundary. For a custom program the
// learner can select an existing statement to choose an insertion point.
export function addCard(
  source: string,
  recipe: Recipe,
  syntax: Syntax,
  after?: CodeCard,
) {
  const lines = source.split("\n");
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const format = (code: string, pad = "") =>
    code
      .split("\n")
      .map((s) => pad + s)
      .join(newline);
  const insert = (line: number, pad = "", code = recipe.code) => {
    if (!source.trim()) return format(code, pad) + newline;
    lines.splice(line, 0, format(code, pad) + (newline === "\r\n" ? "\r" : ""));
    return lines.join("\n");
  };
  const page = syntax === "game" || syntax === "web";
  if (page && recipe.place === "page") {
    const pos = source.search(/<\/main>|<script\b|<\/body>/i);
    return pos < 0
      ? source + newline + recipe.code
      : source.slice(0, pos) +
          newline +
          recipe.code +
          newline +
          source.slice(pos);
  }
  if (page && recipe.place === "end") {
    const end = source.lastIndexOf("</script>");
    return end < 0
      ? source + newline + "<script>" + recipe.code + "</script>"
      : source.slice(0, end) +
          newline +
          recipe.code +
          newline +
          source.slice(end);
  }
  if (page && recipe.place === "frame") {
    const frame = source.match(
      /function\s+(?:tick|show|animate|gameLoop|loop|frame|draw|update)\s*\([^)]*\)\s*\{/,
    );
    if (!frame)
      throw Error("Select a drawing command inside the frame function first.");
    const start = frame.index! + frame[0].length;
    const end = source.indexOf("requestAnimationFrame(", start);
    const clear = source.indexOf(".clearRect(", start);
    const boundary =
      recipe.category === "Looks" || clear < start || clear > end
        ? end
        : source.lastIndexOf("ctx", clear);
    if (
      boundary < start ||
      /<\/script>|^\s*}\s*$/m.test(source.slice(start, boundary))
    )
      throw Error("Open Code to place this action inside the frame function.");
    return (
      source.slice(0, boundary) +
      newline +
      format(recipe.code, "  ") +
      newline +
      "  " +
      source.slice(boundary)
    );
  }
  if (syntax === "cpp") {
    if (recipe.code === "int points = 0;") return insert(0);
    const section = recipe.place === "setup" ? "setup" : "loop";
    if (!source.trim())
      return (
        "void setup() {\n  Serial.begin(9600);\n" +
        (section === "setup" ? format(recipe.code, "  ") + "\n" : "") +
        "}\n\nvoid loop() {\n" +
        (section === "loop" ? format(recipe.code, "  ") + "\n" : "") +
        "}\n"
      );
    if (
      section === "loop" &&
      after?.action &&
      after.line > lines.findIndex((s) => /^\s*void\s+loop\s*\(/.test(s)) &&
      after.indent > 0
    )
      return insert(after.line + 1, " ".repeat(after.indent));
    const start = lines.findIndex((s) =>
      new RegExp("^\\s*void\\s+" + section + "\\s*\\(\\s*\\)\\s*\\{").test(s),
    );
    if (start < 0)
      throw Error(
        "Add a void " + section + "() section in Code to use this block.",
      );
    if (lines[start].trimEnd().endsWith("}")) {
      const end = lines[start].lastIndexOf("}");
      lines[start] =
        lines[start].slice(0, end) +
        newline +
        format(recipe.code, "  ") +
        newline +
        lines[start].slice(end);
      return lines.join("\n");
    }
    const end = lines.findIndex(
      (s, i) =>
        i > start &&
        s.trim() === "}" &&
        s.search(/\S/) === lines[start].search(/\S/),
    );
    if (end < 0)
      throw Error("Check the closing brace of " + section + " in Code.");
    if (end === start + 2 && !lines[start + 1].trim()) {
      lines[start + 1] = format(recipe.code, "  ");
      return lines.join("\n");
    }
    return insert(end, "  ");
  }
  if (recipe.place === "setup") {
    let pos = 0;
    while (pos < lines.length && /^(?:from |import |#|$)/.test(lines[pos]))
      pos++;
    return insert(pos);
  }
  if (after?.action && !/^\s*return\b|^asyncio\.run/.test(lines[after.line]))
    return insert(after.line + 1, lines[after.line].match(/^\s*/)![0]);
  const loop = lines.findIndex((s) =>
    /^\s*while\s*(?:True:|\(true\)\s*\{)\s*$/.test(s),
  );
  if (loop >= 0) {
    let end = loop + 1;
    while (
      end < lines.length &&
      lines[end].trim() &&
      lines[end].search(/\S/) > lines[loop].search(/\S/)
    )
      end++;
    return insert(
      end,
      lines[loop].match(/^\s*/)![0] + (syntax === "python" ? "    " : "  "),
    );
  }
  return insert(lines.at(-1) === "" ? lines.length - 1 : lines.length);
}
