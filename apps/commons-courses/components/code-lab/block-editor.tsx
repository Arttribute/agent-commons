import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  X,
  Plus,
  Trash2,
  Code2,
  MessageCircle,
  Blocks,
} from "lucide-react";
import {
  codeCards,
  editSlot,
  addCard,
  recipes,
  type Syntax,
  type CodeCard,
  type Field,
  type Recipe,
} from "@/lib/code-lab/code-blocks";
import {
  boards,
  pinName,
  type CodeView,
  type Board,
} from "@/lib/code-lab/project";
import {
  accepts,
  connectBlock,
  changePiece,
  type Piece,
  locatePiece,
  programStacks,
  socketsFor,
  type Join,
  type Socket,
  type Stack,
} from "@/lib/code-lab/block-connections";
import "./block-editor.css";

function highlight(code: string, python: boolean) {
  const tokens = code.split(
    python
      ? /(#[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:from|import|print|async|def|await|for|in|while|True|False|return|if|else|None|class|try|except)\b|\b\d+(?:\.\d+)?\b)/g
      : /(\/\/[^\n]*|#[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:function|const|let|var|void|int|float|bool|long|return|if|else|for|of|while|true|false|HIGH|LOW|INPUT|OUTPUT|pinMode|digitalWrite|delay|analogWrite|Serial|console)\b|\b\d+(?:\.\d+)?\b)/g,
  );
  return tokens.map((s, i) =>
    i % 2 === 0 ? (
      s
    ) : (
      <span
        key={i}
        style={{
          color: /^(#|\/\/)/.test(s)
            ? "#9aa9b7"
            : /^["']/.test(s)
              ? "#bbea92"
              : /^\d/.test(s)
                ? "#ffca85"
                : /^[A-Z]/.test(s)
                  ? "#83e2ed"
                  : "#c5acf9",
        }}
      >
        {s}
      </span>
    ),
  );
}
function TextEditor({
  code,
  python,
  write,
  label,
  disabled,
  maxLength,
  area,
  mark,
  select,
  run,
}: {
  code: string;
  python: boolean;
  write: (code: string) => void;
  label: string;
  disabled: boolean;
  maxLength: number;
  area: RefObject<HTMLTextAreaElement | null>;
  mark?: CodeCard;
  select: (line: number) => void;
  run?: () => void;
}) {
  const mirror = useRef<HTMLPreElement>(null);
  const numbers = useRef<HTMLPreElement>(null);
  return (
    <div className="code-writing relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#18212a]">
      <pre
        aria-hidden
        ref={numbers}
        className="lab-source absolute inset-y-0 left-0 w-10 overflow-hidden pr-2 text-right text-[#8594a0]"
      >
        {code
          .split("\n")
          .map((_, i) => i + 1)
          .join("\n")}
      </pre>
      <div className="absolute inset-y-0 right-0 left-10">
        <pre
          ref={mirror}
          aria-hidden
          className="lab-source pointer-events-none absolute inset-0 overflow-hidden text-[#e6eff5]"
        >
          {mark && (
            <span
              data-source-line={mark.line + 1}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 14 + 21 * mark.line,
                height: (mark.last - mark.line + 1) * 21,
                background: "rgb(102 212 225 / 17%)",
              }}
            />
          )}
          {highlight(code, python)}
          {"\n"}
        </pre>
        <textarea
          wrap="off"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          maxLength={maxLength}
          readOnly={disabled}
          aria-label={label}
          ref={area}
          onSelect={(e) =>
            select(
              code.slice(0, e.currentTarget.selectionStart).split("\n").length -
                1,
            )
          }
          value={code}
          onChange={(e) => write?.(e.target.value)}
          className="lab-source absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent text-transparent caret-white outline-none selection:bg-cyan-400/30"
          onScroll={(e) => {
            mirror.current?.scrollTo(
              e.currentTarget.scrollLeft,
              e.currentTarget.scrollTop,
            );
            numbers.current?.scrollTo(0, e.currentTarget.scrollTop);
          }}
          onKeyDown={(e) => {
            if (!disabled && run && e.shiftKey && e.key === "Enter") {
              e.preventDefault();
              run();
              return;
            }
            if (
              disabled ||
              e.key !== "Tab" ||
              e.shiftKey ||
              e.ctrlKey ||
              e.altKey ||
              code.length > maxLength - 5
            )
              return;
            e.preventDefault();
            const el = e.currentTarget,
              a = el.selectionStart,
              b = el.selectionEnd,
              space = python ? "    " : "  ";
            write(code.slice(0, a) + space + code.slice(b));
            requestAnimationFrame(() =>
              el.setSelectionRange(a + space.length, a + space.length),
            );
          }}
        />
      </div>
    </div>
  );
}

const ViewContext = createContext<{
  view: CodeView;
  switchView: (view: CodeView) => void;
}>({ view: "blocks", switchView: () => {} });
// The lesson only chooses the initial view. Classroom refreshes, a peer's
// choice and undoing project edits must never switch this learner's editor.
export function CodeViewProvider({
  initial,
  children,
}: {
  initial: CodeView;
  children: ReactNode;
}) {
  const [view, switchView] = useState(initial);
  return (
    <ViewContext.Provider value={{ view, switchView }}>
      {children}
    </ViewContext.Provider>
  );
}
export function CodeViewSwitch() {
  const { view, switchView } = useContext(ViewContext);
  return (
    <div className="code-view-switch" role="group" aria-label="Code view">
      <button
        type="button"
        aria-label="Show blocks"
        aria-pressed={view === "blocks"}
        onClick={() => switchView("blocks")}
      >
        <Blocks size={14} /> Blocks
      </button>
      <button
        type="button"
        aria-label="Show code"
        aria-pressed={view === "code"}
        onClick={() => switchView("code")}
      >
        <Code2 size={14} /> Code
      </button>
    </div>
  );
}
const friendly: Record<string, string> = {
  ArrowRight: "→",
  ArrowLeft: "←",
  ArrowUp: "↑",
  ArrowDown: "↓",
  x: "x",
  y: "y",
  "<": "is less than",
  ">": "is greater than",
  "==": "equals",
  "!=": "differs from",
  "<=": "is at most",
  ">=": "is at least",
  HIGH: "on",
  LOW: "off",
  OUTPUT: "output",
  INPUT: "input",
  INPUT_PULLUP: "input with pull-up",
  analogRead: "dial value",
  digitalRead: "button state",
  distanceCm: "distance",
  IN: "input",
  OUT: "output",
  h1: "Heading",
  h2: "Heading",
  strong: "Title",
  p: "Paragraph",
  nav: "Navigation",
  small: "Instructions",
  button: "Button",
  ADC: "sensor input",
  PWM: "adjustable power",
};
function Slot({
  field,
  board,
  index,
  write,
}: {
  field: Field;
  board?: Board;
  index: string | number;
  write: (v: string) => void;
}) {
  const [draft, set] = useState<string>();
  const { value, kind, min, max } = field;
  const label =
    (kind === "pin" && typeof index === "number"
      ? "Pin for block "
      : field.name + " ") + index;
  if (kind === "read")
    return (
      <span className="code-chip" title={value}>
        {friendly[value] ??
          (value.length > 26 && field.name !== "Note" ? field.name : value)}
      </span>
    );
  if (kind === "level" || kind === "pin" || kind === "mode") {
    const device = board === "pico" ? "pico" : "uno";
    const options =
      kind === "level"
        ? /^\d+$/.test(value)
          ? ["1", "0"]
          : ["HIGH", "LOW"]
        : kind === "mode"
          ? ["OUTPUT", "INPUT", "INPUT_PULLUP"]
          : boards[device].pins.map((n) => String(n));
    if (!options.includes(value)) options.unshift(value);
    return (
      <select
        aria-label={label}
        value={value}
        onChange={(e) => write(e.target.value)}
      >
        {options.map((v) => (
          <option key={v} value={v}>
            {kind === "pin"
              ? v === "13" && device === "uno"
                ? "D13 · LED"
                : v === "LED_BUILTIN"
                  ? "Built-in LED"
                  : /^\d+$/.test(v)
                    ? pinName(device, Number(v))
                    : v
              : kind === "level" && /^\d+$/.test(v)
                ? v === "1"
                  ? "on"
                  : "off"
                : (friendly[v] ?? v)}
          </option>
        ))}
      </select>
    );
  }
  const numeric = kind === "number";
  return (
    <input
      aria-label={label}
      value={draft ?? value}
      type={numeric ? "number" : kind === "color" ? "color" : "text"}
      step={min === undefined || field.name === "Seconds" ? "any" : 1}
      min={min}
      max={max}
      maxLength={220}
      style={{
        width:
          kind === "color"
            ? 34
            : Math.min(
                numeric ? 90 : 215,
                Math.max(numeric ? 55 : 74, (draft ?? value).length * 7.5 + 26),
              ),
      }}
      onChange={(e) => {
        const next = e.target.value;
        set(next);
        write(next);
      }}
      onBlur={() => set(undefined)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

export function BlockEditor({
  code,
  syntax,
  board,
  label,
  write,
  disabled = false,
  children,
  footer,
  run,
  ask,
}: {
  code: string;
  syntax: Syntax;
  board?: Board;
  label: string;
  write: (code: string, viaBlocks: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
  run?: () => void;
  ask?: (s: string) => void;
}) {
  const { view: mode, switchView } = useContext(ViewContext);
  const [line, highlight] = useState(-1);
  const [palette, toggle] = useState(false);
  const [insertAt, aim] = useState<Socket>();
  const [placing, place] = useState<Join>();
  const [target, snap] = useState<Socket>();
  const [dragging, setDragging] = useState(false);
  const drag = useRef<
    | {
        x: number;
        y: number;
        id: number;
        join: Join;
        started: boolean;
        destination?: Socket;
      }
    | undefined
  >(undefined);
  const ghost = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const [error, report] = useState("");
  const area = useRef<HTMLTextAreaElement>(null),
    stack = useRef<HTMLDivElement>(null);
  const active = mode === "blocks";
  const cards = useMemo(() => codeCards(code, syntax), [code, syntax]);
  const lines = useMemo(() => code.split("\n"), [code]);
  const mark = cards.find((c) => c.line <= line && line <= c.last);
  const root = useMemo(
    () => programStacks(code, syntax, cards),
    [cards, code, syntax],
  );
  const sockets = useMemo(() => {
    const map = new Map<Stack, Socket[]>();
    function add(stack: Stack) {
      map.set(stack, socketsFor(stack, syntax));
      for (const p of stack.items) if (p.body) add(p.body);
    }
    add(root);
    return map;
  }, [root, syntax]);
  const locations = useMemo(
    () => Array.from(sockets.values()).flat(),
    [sockets],
  );
  const selection = mark && locatePiece(root, mark);
  const options = useMemo(
    () => (active ? recipes(syntax, board, code) : []),
    [active, code, syntax, board],
  );
  const maxLength = syntax === "web" || syntax === "game" ? 48000 : 24000;
  function apply(next: string) {
    if (disabled || next === code) return;
    if (next.length > maxLength) {
      report("This addition would exceed the program size limit.");
      return;
    }
    report("");
    write(next, true);
  }
  useEffect(() => {
    if (line < 0) return;
    if (active) {
      const box = stack.current;
      const el = box?.querySelector<HTMLElement>(
        '[data-card-line="' + (mark?.line ?? line) + '"]',
      );
      if (box && el)
        box.scrollTop +=
          el.getBoundingClientRect().top -
          box.getBoundingClientRect().top -
          box.clientHeight * 0.42;
    } else if (area.current) {
      area.current.scrollTop = Math.max(
        0,
        14 + 21 * line - area.current.clientHeight / 2,
      );
    }
    // Jump only when switching views. Typing or clicking never recenters the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  function showLine(n: number, open = false) {
    highlight(n);
    if (open) {
      toggle(false);
      switchView("code");
    }
  }
  function cancel() {
    toggle(false);
    place(undefined);
    aim(undefined);
    snap(undefined);
    setDragging(false);
    drag.current = undefined;
  }
  function commit(next: string, at: number) {
    cancel();
    apply(next);
    showLine(at);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const box = stack.current;
        const el = box?.querySelector<HTMLElement>(
          '[data-card-line="' + at + '"]',
        );
        if (box && el) {
          const rect = el.getBoundingClientRect(),
            view = box.getBoundingClientRect();
          if (rect.top < view.top || rect.bottom > view.bottom)
            box.scrollTop += rect.top - view.top - box.clientHeight * 0.4;
        }
      }),
    );
  }
  function connect(join: Join, to: Socket) {
    if (
      !locations.includes(to) ||
      ("from" in join && !sockets.has(join.from))
    ) {
      cancel();
      return;
    }
    const next = connectBlock(code, syntax, join, to);
    if (!next) {
      cancel();
      report("Choose a socket inside a compatible group.");
      return;
    }
    commit(next.code, next.line);
  }
  function add(r: Recipe) {
    const join = { recipe: r };
    if (insertAt && locations.includes(insertAt))
      return connect(join, insertAt);
    const group = selection?.piece.body;
    const slot = group
      ? sockets.get(group)?.at(-1)
      : selection?.from &&
        sockets.get(selection.from)?.find((s) => s.at === selection.piece.end);
    if (slot && accepts(join, slot, syntax)) return connect(join, slot);
    try {
      const next = addCard(code, r, syntax, mark);
      const at = next.split("\n").findIndex((s, i) => s !== lines[i]);
      commit(next, Math.max(0, at));
    } catch (e) {
      cancel();
      report((e as Error).message);
    }
  }
  function change(piece: Piece, op: "delete" | "duplicate") {
    const next = changePiece(code, piece, op, syntax);
    commit(next, op === "duplicate" ? piece.end : piece.card.line);
  }
  function startDrag(e: PointerEvent, join: Join) {
    if (disabled || e.button !== 0 || !e.isPrimary) return;
    suppressClick.current = false;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      join,
      started: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function moveDrag(e: PointerEvent) {
    const d = drag.current,
      box = stack.current;
    if (!d || d.id !== e.pointerId || !box) return;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      d.started = true;
      setDragging(true);
      place(d.join);
    }
    const bounds = box.getBoundingClientRect();
    if (ghost.current) {
      ghost.current.style.left = e.clientX - bounds.left + 10 + "px";
      ghost.current.style.top = e.clientY - bounds.top + 12 + "px";
    }
    let found: Socket | undefined;
    if (
      e.clientX >= bounds.left - 6 &&
      e.clientX <= bounds.right + 6 &&
      e.clientY >= bounds.top - 10 &&
      e.clientY <= bounds.bottom + 10
    ) {
      if (e.clientY < bounds.top + 30) box.scrollTop -= 12;
      if (e.clientY > bounds.bottom - 30) box.scrollTop += 12;
      let min = 50;
      for (const el of box.querySelectorAll<HTMLButtonElement>(
        "[data-socket]",
      )) {
        const rect = el.getBoundingClientRect();
        const dist = Math.abs(e.clientY - (rect.top + rect.height / 2));
        if (dist < min) {
          min = dist;
          found = locations[Number(el.dataset.socket)];
        }
      }
    }
    d.destination = found;
    snap(found);
  }
  function endDrag(e: PointerEvent) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = undefined;
    if (!d.started) return;
    suppressClick.current = true;
    requestAnimationFrame(() => {
      suppressClick.current = false;
    });
    if (d.destination) connect(d.join, d.destination);
    else cancel();
  }
  const loop = cards.find((c) => c.label === "Forever");
  const number = (card: CodeCard, i: number) =>
    syntax === "cpp" && loop
      ? card.line > loop.line
        ? card.line - loop.line
        : "in setup " + (i + 1)
      : i + 1;
  const prompt = (c: CodeCard) =>
    "Help me understand or change this block in " +
    label +
    " · line " +
    (c.line + 1) +
    "\n" +
    c.label.replace(/\{(\d+)\}/g, (_, n) => c.fields[+n]?.value ?? "") +
    "\n" +
    lines
      .slice(c.line, c.last + 1)
      .join("\n")
      .slice(0, 420);
  function renderStack(group: Stack): ReactNode {
    const slots = sockets.get(group) ?? [];
    function socket(at: number) {
      const join = placing;
      const s = slots.find((s) => s.at === at);
      if (!s || !join || !accepts(join, s, syntax)) return null;
      return (
        <button
          type="button"
          className="code-socket"
          data-socket={locations.indexOf(s)}
          data-snap={target === s}
          aria-label={"Connect before line " + (s.at + 1)}
          onClick={() => connect(join, s)}
        >
          <span>Connect here</span>
        </button>
      );
    }
    return (
      <>
        {group.items.map((piece, i) => {
          const c = piece.card,
            current = c === mark,
            custom = c.category === "Code";
          const join = { piece, from: group };
          const move = piece.movable && group.closed && !disabled;
          const selected =
            placing && "piece" in placing && placing.piece === piece;
          const prev = group.items[i - 1],
            next = group.items[i + 1];
          const up =
            move &&
            current &&
            prev &&
            slots.find(
              (s) => s.at === prev.card.line && accepts(join, s, syntax),
            );
          const down =
            move &&
            current &&
            next &&
            slots.find((s) => s.at === next.end && accepts(join, s, syntax));
          const label = "Move block on line " + (c.line + 1);
          return (
            <div
              className={piece.body ? "code-group" : "code-row"}
              key={c.line}
              data-moving={!!selected}
            >
              {socket(c.line)}
              <div
                data-card-line={c.line}
                data-flavor={c.category}
                data-active={current}
                className={"code-brick" + (piece.body ? " code-head" : "")}
                onClick={() => {
                  if (!placing) {
                    showLine(c.line, custom);
                    toggle(false);
                    aim(undefined);
                  }
                }}
                onFocus={() => {
                  if (!current && !placing) showLine(c.line);
                }}
              >
                <div className="code-sentence">
                  {move ? (
                    <button
                      type="button"
                      className="code-grip"
                      aria-label={label}
                      title="Drag or select where to connect"
                      onPointerDown={(e) => startDrag(e, join)}
                      onClick={(e) => {
                        e.stopPropagation();
                        cancel();
                        if (!selected) {
                          showLine(c.line);
                          place(join);
                        }
                      }}
                    >
                      <GripVertical size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="code-line"
                      aria-label={"Show line " + (c.line + 1)}
                      onClick={() => showLine(c.line, true)}
                    >
                      {c.line + 1}
                    </button>
                  )}
                  {c.label.split(/(\{\d+\})/).map((text, j) => {
                    if (!text.startsWith("{")) return text;
                    const f = c.fields[Number(text.slice(1, -1))];
                    return f ? (
                      <Slot
                        key={j + f.name}
                        field={f}
                        board={board}
                        index={number(c, cards.indexOf(c))}
                        write={(v) => apply(editSlot(code, c, f, v))}
                      />
                    ) : null;
                  })}
                  {custom && (
                    <small>
                      {c.last === c.line
                        ? "L" + (c.line + 1)
                        : "L" + (c.line + 1) + "–" + (c.last + 1)}
                    </small>
                  )}
                  {move && current && !placing && (
                    <span
                      className="code-ops"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={!up}
                        title="Move up"
                        aria-label="Move up"
                        onClick={() => up && connect(join, up)}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={!down}
                        title="Move down"
                        aria-label="Move down"
                        onClick={() => down && connect(join, down)}
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        title="Duplicate block"
                        aria-label="Duplicate block"
                        onClick={() => change(piece, "duplicate")}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        title="Delete block"
                        aria-label="Delete block"
                        onClick={() => change(piece, "delete")}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  )}
                </div>
              </div>
              {piece.body && (
                <div className="code-body" data-flavor={c.category}>
                  {renderStack(piece.body)}
                  {!disabled && !!sockets.get(piece.body)?.length && (
                    <button
                      type="button"
                      className="code-append"
                      aria-label={
                        "Add inside " +
                        c.label.replace(/\{\d+\}/g, "").trim() +
                        " on line " +
                        (c.line + 1)
                      }
                      title="Connect a block here"
                      onClick={() => {
                        cancel();
                        showLine(c.line);
                        aim(sockets.get(piece.body!)?.at(-1));
                        toggle(true);
                      }}
                    >
                      <Plus size={12} />
                      {!piece.body.items.length ? " Add block" : ""}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {socket(group.end)}
      </>
    );
  }
  const paletteOptions = insertAt
    ? options.filter((r) => accepts({ recipe: r }, insertAt, syntax))
    : options;
  return (
    <div
      className="block-workspace"
      data-mode={mode}
      onKeyDown={(e) => {
        if (e.key === "Escape" && (placing || palette)) {
          e.stopPropagation();
          cancel();
        }
      }}
    >
      {board !== "notebook" && (
        <div className="block-modes" onClickCapture={cancel}>
          {children}
          <CodeViewSwitch />
        </div>
      )}
      {!active && footer}
      {error && (
        <button
          type="button"
          role="alert"
          className="bg-amber-50 text-xs text-amber-950 p-2 text-left"
          onClick={() => report("")}
        >
          {error}
        </button>
      )}
      <div className="block-deck">
        {active && (
          <div
            className="code-building"
            data-placing={!!placing}
            data-dragging={dragging}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={cancel}
            onClickCapture={(e) => {
              if (suppressClick.current) {
                suppressClick.current = false;
                e.stopPropagation();
              }
            }}
          >
            <div className="code-shelf">
              <button
                type="button"
                aria-expanded={palette}
                onClick={() => {
                  if (placing || palette) cancel();
                  else toggle(true);
                }}
                disabled={disabled}
              >
                {palette || placing ? <X size={14} /> : <Plus size={14} />}{" "}
                {placing ? "Cancel" : palette ? "Close" : "Add block"}
              </button>
              {placing ? (
                <span role="status">Choose where to connect</span>
              ) : mark ? (
                <button
                  type="button"
                  className="source-jump"
                  onClick={() => showLine(mark.line, true)}
                >
                  <Code2 size={13} /> View line {mark.line + 1}
                </button>
              ) : (
                <span>Drag the dots to connect blocks</span>
              )}
              {mark && ask && (
                <button
                  type="button"
                  aria-label="Ask Copilot about this block"
                  onClick={() => ask(prompt(mark))}
                >
                  <MessageCircle size={14} />
                </button>
              )}
            </div>
            {palette && (
              <div
                className="code-palette"
                role="group"
                aria-label="Available blocks"
              >
                {[...new Set(paletteOptions.map((r) => r.category))].map(
                  (cat) => (
                    <div key={cat} data-flavor={cat}>
                      <h4>{cat}</h4>
                      {paletteOptions
                        .filter((r) => r.category === cat)
                        .map((r) => (
                          <button
                            type="button"
                            key={r.title}
                            onPointerDown={(e) => startDrag(e, { recipe: r })}
                            onClick={() => add(r)}
                          >
                            {r.title}
                          </button>
                        ))}
                    </div>
                  ),
                )}
              </div>
            )}
            <div ref={stack} className="code-stack" aria-label="Program blocks">
              {!cards.length ? (
                <p className="text-stone-600 p-3">
                  Choose Add block to start a program.
                </p>
              ) : null}
              {renderStack(root)}
            </div>
            {placing && dragging && (
              <div className="code-ghost" ref={ghost} aria-hidden>
                {"piece" in placing
                  ? placing.piece.card.label.replace(
                      /\{\d+\}/g,
                      (_, n) => placing.piece.card.fields[+n]?.value ?? "",
                    )
                  : placing.recipe.title}
              </div>
            )}
          </div>
        )}
        {!active && (
          <TextEditor
            code={code}
            label={label}
            maxLength={maxLength}
            disabled={disabled}
            python={syntax === "python"}
            area={area}
            mark={mark}
            select={highlight}
            run={run}
            write={(v) => {
              report("");
              write(v, false);
            }}
          />
        )}
      </div>
    </div>
  );
}
