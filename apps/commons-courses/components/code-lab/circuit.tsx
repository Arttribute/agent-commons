import { useState, useRef } from "react";
import {
  Cable,
  Check,
  CircleX,
  Download,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  available,
  boards,
  circuitIssue,
  parts,
  pinName,
  type Component,
  type Kind,
  type Project,
} from "@/lib/code-lab/project";
import { Button } from "@/components/ui/button";

const wires = [
  "#e6a119",
  "#0b988b",
  "#e26c4f",
  "#8764d9",
  "#4283ce",
  "#d7528b",
  "#618e35",
  "#7c706d",
];
export function download(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PartArt({ kind, value = 0 }: { kind: Kind; value?: number }) {
  switch (kind) {
    case "led":
      return (
        <>
          <path d="M-7 26V5M7 26V5" stroke="#938b7b" strokeWidth="3" />
          <path
            d="M-14 9V-7a14 14 0 0 1 28 0V9Z"
            fill={value ? "#ff493a" : "#9b2524"}
            stroke="#782729"
          />
          <rect x="-17" y="7" width="34" height="6" rx="2" fill="#bf3530" />
          <path
            d="M-8 2V-9q0-5 5-6"
            stroke="#fff"
            strokeOpacity=".67"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          {value > 0 && (
            <circle cy="-5" r="24" opacity={value / 240} fill="#ff7e42" />
          )}
          {value > 0 && (
            <circle cy="-5" r="9" opacity={value / 100} fill="#ffefac" />
          )}
        </>
      );
    case "sonar":
      return (
        <>
          <rect x="-43" y="-21" width="86" height="42" rx="4" fill="#164a82" />
          {[-22, 22].map((x) => (
            <g key={x}>
              <circle cx={x} r="17" fill="#ccd4d7" />
              <circle cx={x} r="13" fill="#344453" />
              <circle
                cx={x}
                r="8"
                fill="#17232b"
                stroke="#817e57"
                strokeWidth="3"
              />
            </g>
          ))}
        </>
      );
    case "motor":
      return (
        <>
          <rect
            x="-28"
            y="-17"
            width="51"
            height="34"
            rx="9"
            fill="#acb6c0"
            stroke="#5d6b75"
          />
          <rect x="-20" y="-13" width="35" height="7" rx="3" fill="#dde6ea" />
          <rect x="-32" y="-12" width="7" height="24" rx="2" fill="#305369" />
          <circle
            cx="20"
            r="18"
            fill="#455a64"
            stroke="#85919d"
            strokeWidth="3"
          />
          <g transform="translate(20 0)">
            <g>
              {value > 0 && (
                <animateTransform
                  attributeName="transform"
                  type="rotate"
                  from="0"
                  to="360"
                  dur={String(32 / value) + "s"}
                  repeatCount="indefinite"
                />
              )}
              <path
                d="M0-13V13M-13 0H13"
                stroke="#ffdb66"
                strokeWidth="6"
                strokeLinecap="round"
              />
            </g>
            <circle r="4" fill="#fdf3cd" />
          </g>
        </>
      );
    case "servo":
      return (
        <>
          <rect
            x="-26"
            y="-16"
            width="52"
            height="36"
            rx="4"
            fill="#2463a2"
            stroke="#103d77"
            strokeWidth="2"
          />
          <circle r="13" fill="#194470" />
          <g transform={"rotate(" + (value - 90) + ")"}>
            <rect
              x="-5"
              y="-26"
              width="10"
              height="32"
              rx="5"
              fill="#fff"
              stroke="#748d9b"
            />
            <circle cy="-20" r="2.5" fill="#445164" />
          </g>
          <circle r="5" fill="#dce4ef" />
        </>
      );
    case "buzzer":
      return (
        <>
          <circle r="23" fill="#292e35" stroke="#111827" strokeWidth="2" />
          <circle r="6" fill="#b8a978" />
          {value > 0 && (
            <path
              d="M10-8Q18 0 10 8M15-12Q26 0 15 12M-10-8Q-18 0-10 8M-15-12Q-26 0-15 12"
              stroke="#ffdb66"
              strokeWidth="2"
              fill="none"
            />
          )}
        </>
      );
    case "dial":
      return (
        <>
          <circle r="23" fill="#163d63" />
          <circle r="19" fill="#4395cc" />
          <path
            d="M0 0V-16"
            stroke="white"
            strokeWidth="4"
            strokeLinecap="round"
            transform={"rotate(" + (value * 2.7 - 135) + ")"}
          />
        </>
      );
    case "button":
      return (
        <>
          <rect
            x="-20"
            y="-20"
            width="40"
            height="40"
            rx="5"
            fill="#c3cbd1"
            stroke="#55606c"
            strokeWidth="2"
          />
          <circle
            r={value ? 12 : 14}
            fill={value ? "#75bb4d" : "#313942"}
            stroke="#111827"
            strokeWidth="2"
          />
        </>
      );
  }
}

export function Palette({
  project,
  add,
}: {
  project: Project;
  add: (kind: Kind) => void;
}) {
  const [search, setSearch] = useState("");
  const matches = (Object.keys(parts) as Kind[]).filter(
    (k) =>
      !(project.board === "pico" && k === "sonar") &&
      (k + " " + parts[k].name)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <div className="mt-4 border-t border-stone-200 pt-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-semibold">Components</h3>
        <span className="text-xs text-stone-500">
          {project.components.length} / 8
        </span>
      </div>
      <label className="mb-2 flex items-center gap-1 rounded-lg border border-stone-200 px-2 text-xs">
        <Search size={14} />
        <input
          type="search"
          className="w-full py-2 outline-none"
          placeholder="Find a part"
          aria-label="Find a part"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-2 gap-1.5">
        {matches.map((kind) => (
          <button
            key={kind}
            title={parts[kind].help}
            disabled={project.components.length >= 8}
            onClick={() => add(kind)}
            className="group relative flex min-h-20 flex-col items-center justify-center rounded-lg border border-stone-200 p-1 text-[11px] leading-4 hover:border-teal-500 hover:bg-teal-50 disabled:opacity-50"
          >
            <Plus
              className="absolute right-1 top-1 text-stone-400 group-hover:text-teal-700"
              size={12}
            />
            <svg viewBox="-45 -30 90 60" className="h-10 w-full">
              <PartArt kind={kind} />
            </svg>
            {parts[kind].name}
          </button>
        ))}
      </div>
      {!matches.length && (
        <p className="text-xs text-stone-500">
          No matching parts for this board.
        </p>
      )}
    </div>
  );
}

type Target = { index: number; port: number };

function reading(c: Component, level = 0) {
  switch (c.kind) {
    case "sonar":
      return c.value + " cm";
    case "button":
      return c.value ? "HIGH" : "LOW";
    case "dial":
      return c.value + "%";
    case "servo":
      return level + "°";
    case "buzzer":
      return level ? level + " Hz" : "Silent";
    default:
      return level + "%";
  }
}

export function Circuit({
  project,
  values,
  change,
  select,
  selected,
  input,
}: {
  project: Project;
  values: number[];
  change: (p: Project) => void;
  select: (index: number) => void;
  selected: number;
  input: (index: number, value: number) => void;
}) {
  const [mode, setMode] = useState("Circuit");
  const [target, setTarget] = useState<Target | null>(null);
  const [issue, setIssue] = useState("");
  const [moving, setMoving] = useState<{
    index: number;
    x: number;
    y: number;
  } | null>(null);
  const drag = useRef<{ index: number; x: number; y: number } | null>(null);
  const { components, board } = project;
  const pins: number[] = boards[board].pins;
  const current = components[selected];
  const pico = board === "pico";
  const width = 620,
    height = Math.max(412, Math.ceil(components.length / 2) * 134 + 52);
  const boardX = 42,
    boardY = height / 2 - 151;
  function position(part: Component, i: number) {
    const custom = moving?.index === i ? moving : part;
    const many = components.length > 3;
    const rows = many ? Math.ceil(components.length / 2) : components.length;
    return {
      x:
        custom.x !== undefined
          ? 298 + custom.x * 238
          : many
            ? 352 + (i % 2) * 166
            : 449,
      y:
        custom.y !== undefined
          ? 72 + custom.y * (height - 144)
          : height / 2 +
            ((many ? Math.floor(i / 2) : i) - (rows - 1) / 2) * 129,
    };
  }
  function update(index: number, part: Component) {
    const next = components.map((c, i) => (i === index ? part : c));
    const error = circuitIssue(board, next);
    if (error) {
      setIssue(error);
      return;
    }
    setIssue("");
    setTarget(null);
    change({ ...project, components: next });
  }
  function wire({ index, port }: Target, n: number | null) {
    const part = components[index];
    if (part)
      update(index, {
        ...part,
        pins: part.pins.map((before, i) => (i === port ? n : before)),
      });
  }
  const power = pico ? "3V3" : "5V";
  const table = components.flatMap((part, index) =>
    part.pins.map((n, j) => [
      String(index + 1),
      parts[part.kind].name,
      parts[part.kind].ports[j],
      n === null ? "Open" : pinName(board, n),
    ]),
  );
  function point(event: React.PointerEvent<SVGElement>) {
    const svg =
      event.currentTarget instanceof SVGSVGElement
        ? event.currentTarget
        : event.currentTarget.ownerSVGElement!;
    const matrix = svg.getScreenCTM()!;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse(),
    );
  }
  const pinY = (n: number) =>
    boardY + 15 + (pins.indexOf(n) * 271) / (pins.length - 1);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-stone-200 bg-white px-3 py-2">
        {["Circuit", "Schematic", "Parts list"].map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            className={
              "rounded-md px-2 py-1 text-xs font-medium " +
              (mode === m
                ? "bg-stone-900 text-white"
                : "text-stone-600 hover:bg-stone-100")
            }
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      {mode === "Parts list" ? (
        <div className="flex-1 overflow-auto bg-white p-4 text-xs">
          <p className="mb-4 font-semibold">
            1 × {boards[board].name} · {components.length} modules
          </p>
          <table className="w-full text-left">
            <thead>
              <tr>
                {["#", "Module", "Signal", "Pin"].map((h) => (
                  <th key={h} className="py-2">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.map((row, i) => (
                <tr key={i} className="border-t border-stone-200">
                  {row.map((s, j) => (
                    <td key={j} className="py-3">
                      {s}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <Button
            size="sm"
            icon={Download}
            className="mt-4"
            onClick={() =>
              download(
                "parts.csv",
                [
                  ["#", "Module", "Signal", "Pin"],
                  ["0", boards[board].name, "", ""],
                  ...table,
                ]
                  .map((row) => row.join(","))
                  .join("\n"),
              )
            }
          >
            Download CSV
          </Button>
        </div>
      ) : (
        <>
          <div className="lab-grid relative flex min-h-48 flex-1 flex-col overflow-auto">
            <svg
              className="min-h-60 w-full flex-1 select-none"
              viewBox={"0 0 " + width + " " + height}
              aria-label="Interactive board and signal wires"
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                const p = point(e);
                if (Math.hypot(d.x - p.x, d.y - p.y) > 5)
                  setMoving({
                    index: d.index,
                    x: Math.max(0, Math.min(1, (p.x - 298) / 238)),
                    y: Math.max(0, Math.min(1, (p.y - 72) / (height - 144))),
                  });
              }}
              onPointerUp={() => {
                if (moving && drag.current)
                  update(moving.index, {
                    ...components[moving.index],
                    x: moving.x,
                    y: moving.y,
                  });
                drag.current = null;
                setMoving(null);
              }}
              onPointerCancel={() => {
                drag.current = null;
                setMoving(null);
              }}
            >
              <g transform={`translate(${boardX} ${boardY})`}>
                <rect
                  width="166"
                  height="302"
                  rx="12"
                  fill={
                    mode === "Schematic" ? "#fff" : pico ? "#08795f" : "#176988"
                  }
                  stroke={pico ? "#095d46" : "#0e536b"}
                  strokeWidth="2"
                />
                {mode === "Circuit" && (
                  <>
                    <rect
                      x="26"
                      y="-9"
                      width="55"
                      height="43"
                      rx="4"
                      fill="#bdc9d1"
                      stroke="#76848e"
                      strokeWidth="2"
                    />
                    <path d="M32 0H75M32 6H75" stroke="white" strokeWidth="2" />
                    <rect
                      x="16"
                      y="55"
                      width="14"
                      height="186"
                      rx="2"
                      fill="#192c32"
                    />
                    {Array.from({ length: 14 }, (_, i) => (
                      <rect
                        key={i}
                        x="20"
                        y={61 + i * 13}
                        width="6"
                        height="6"
                        fill="#c4b083"
                      />
                    ))}
                    <g transform="translate(72 150)">
                      {[-1, 1].map((s) => (
                        <g key={s}>
                          {Array.from({ length: 10 }, (_, i) => (
                            <rect
                              key={i}
                              x={s * 22 - 5}
                              y={i * 10 - 48}
                              width="10"
                              height="5"
                              fill="#ced8da"
                            />
                          ))}
                        </g>
                      ))}
                      <rect
                        x="-19"
                        y="-55"
                        width="38"
                        height="110"
                        rx="3"
                        fill="#162a34"
                      />
                      <circle cx="-10" cy="-45" r="3" fill="#67747a" />
                      <text
                        textAnchor="middle"
                        fill="#c7d5da"
                        fontSize={10}
                        transform="rotate(90)"
                      >
                        {pico ? "RP2040" : "ATmega328P"}
                      </text>
                    </g>
                    <rect
                      x="48"
                      y="226"
                      width="45"
                      height="14"
                      rx="2"
                      fill="#c4d3d6"
                    />
                    {[12, 286].map((y) => (
                      <circle
                        key={y}
                        cx="12"
                        cy={y}
                        r="6"
                        fill="#f1f5f6"
                        stroke="#d4b175"
                        strokeWidth="2"
                      />
                    ))}
                  </>
                )}
                <g
                  textAnchor="middle"
                  fill={mode === "Circuit" ? "white" : "#192c32"}
                >
                  <text x="71" y="75" fontWeight="bold" fontSize="20">
                    {pico ? "PICO" : "UNO"}
                  </text>
                  <text x="70" y="269" fontSize="13">
                    {power} · GND
                  </text>
                </g>
                {pins.map((n) => (
                  <g
                    key={n}
                    transform={"translate(156 " + (pinY(n) - boardY) + ")"}
                    className="cursor-pointer"
                    onClick={() => {
                      if (target) wire(target, n);
                      else {
                        const i = components.findIndex((p) =>
                          p.pins.includes(n),
                        );
                        if (i !== -1) select(i);
                        else if (current) wire({ index: selected, port: 0 }, n);
                      }
                    }}
                  >
                    <title>{pinName(board, n)}</title>
                    <rect
                      x="-44"
                      y="-7"
                      width="56"
                      height="14"
                      fill="transparent"
                    />
                    <text
                      x="-10"
                      y="4"
                      textAnchor="end"
                      fontSize={pico ? 10 : 12}
                      fill={mode === "Circuit" ? "white" : "#142023"}
                    >
                      {pinName(board, n)}
                    </text>
                    <circle
                      r="5"
                      fill={
                        target &&
                        components[target.index] &&
                        available(
                          board,
                          components[target.index].kind,
                        ).includes(n)
                          ? "#fff19c"
                          : "#192d33"
                      }
                      stroke="#dcc38a"
                      strokeWidth="2"
                    />
                  </g>
                ))}
              </g>
              {components.map((c, i) => {
                const { x, y } = position(c, i);
                return c.pins.map((n, j) => {
                  if (n === null) return null;
                  const dy = y + (j - (c.pins.length - 1) / 2) * 32;
                  const mid = 229 + i * 8 + j * 4;
                  const path =
                    mode === "Schematic"
                      ? `M198 ${pinY(n)} H${mid} V${dy} H${x - 73}`
                      : `M198 ${pinY(n)} C${mid + 68} ${pinY(n)},${x - 165} ${dy},${x - 73} ${dy}`;
                  return (
                    <g key={j}>
                      <path
                        d={path}
                        stroke="white"
                        strokeWidth={7}
                        fill="none"
                      />
                      <path
                        d={path}
                        stroke={wires[(i + j * 4) % 8]}
                        strokeWidth={i === selected ? 4.5 : 3.5}
                        strokeLinecap="round"
                        fill="none"
                        className="cursor-pointer"
                        onClick={() => select(i)}
                      />
                    </g>
                  );
                });
              })}
              {components.map((c, i) => {
                const { x, y } = position(c, i);
                const level = values[i] || 0;
                return (
                  <g key={i} transform={`translate(${x} ${y})`}>
                    <g
                      style={{ touchAction: "none", cursor: "grab" }}
                      onPointerDown={(e) => {
                        select(i);
                        setTarget(null);
                        setIssue("");
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const p = point(e);
                        drag.current = { index: i, x: p.x, y: p.y };
                      }}
                    >
                      <rect
                        x="-73"
                        y="-54"
                        width="146"
                        height="108"
                        rx={mode === "Circuit" ? 13 : 1}
                        fill={selected === i ? "#f0fdfa" : "#fff"}
                        stroke={selected === i ? "#0e9488" : "#a3afb5"}
                        strokeWidth="2"
                      />
                      {mode === "Circuit" ? (
                        <g transform="translate(0 -17)">
                          <PartArt
                            kind={c.kind}
                            value={
                              ["dial", "button"].includes(c.kind)
                                ? c.value
                                : level
                            }
                          />
                        </g>
                      ) : (
                        <text
                          y="-19"
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="bold"
                        >
                          {parts[c.kind].ports.join(" · ")}
                        </text>
                      )}
                      <text
                        y="25"
                        textAnchor="middle"
                        fill="#242827"
                        fontSize="13"
                        fontWeight="600"
                      >
                        {parts[c.kind].name}
                      </text>
                      <text
                        y="43"
                        textAnchor="middle"
                        fill="#475b62"
                        fontSize="12"
                      >
                        {c.pins
                          .map((n) => (n === null ? "Open" : pinName(board, n)))
                          .join("/")}{" "}
                        · {reading(c, level)}
                      </text>
                    </g>
                    {c.pins.map((n, j) => (
                      <circle
                        key={j}
                        cx="-73"
                        cy={(j - (c.pins.length - 1) / 2) * 32}
                        r={8}
                        stroke="white"
                        strokeWidth={2}
                        className="cursor-pointer"
                        fill={
                          target?.index === i && target.port === j
                            ? "#262523"
                            : n === null
                              ? "#fa713a"
                              : wires[(i + j * 4) % 8]
                        }
                        onClick={() => {
                          select(i);
                          setTarget({ index: i, port: j });
                          setIssue("");
                        }}
                      >
                        <title>Connect {parts[c.kind].ports[j]} to a pin</title>
                      </circle>
                    ))}
                  </g>
                );
              })}
              {!components.length && (
                <text
                  x="399"
                  y="200"
                  fontSize="17"
                  textAnchor="middle"
                  fill="#536065"
                >
                  Add a component to start wiring
                </text>
              )}
            </svg>
            <div className="p-2 text-center text-[11px] text-stone-500">
              Signal diagram · Modules include their own power and ground
            </div>
          </div>
          {components.some((c) =>
            ["dial", "button", "sonar"].includes(c.kind),
          ) && (
            <div className="space-y-2 border-t border-stone-200 bg-white px-4 py-3">
              {components.map((c, i) =>
                c.kind === "button" ? (
                  <button
                    key={i}
                    className="touch-none select-none rounded-lg bg-stone-900 px-3 py-2 text-xs text-white active:bg-teal-600"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      input(i, 1);
                    }}
                    onLostPointerCapture={() => input(i, 0)}
                    onKeyDown={(e) => {
                      if ([" ", "Enter"].includes(e.key)) input(i, 1);
                    }}
                    onKeyUp={() => input(i, 0)}
                    onBlur={() => input(i, 0)}
                  >
                    Hold button {i + 1} · {reading(c)}
                  </button>
                ) : ["dial", "sonar"].includes(c.kind) ? (
                  <label key={i} className="flex items-center gap-3 text-xs">
                    {c.kind === "dial" ? "Dial" : "Distance"}
                    <input
                      className="min-w-10 flex-1 accent-teal-700"
                      type="range"
                      min={c.kind === "dial" ? 0 : 2}
                      max={c.kind === "dial" ? 100 : 400}
                      value={c.value}
                      onChange={(e) => input(i, Number(e.target.value))}
                    />
                    <strong>{reading(c)}</strong>
                  </label>
                ) : null,
              )}
            </div>
          )}
          {current && (
            <div className="space-y-2 border-t border-stone-200 bg-white p-3 text-xs">
              <div className="flex items-center gap-2">
                <Cable size={16} />
                <select
                  value={selected}
                  aria-label="Selected component"
                  onChange={(e) => {
                    select(Number(e.target.value));
                    setTarget(null);
                  }}
                  className="min-w-0 max-w-full font-semibold"
                >
                  {components.map((c, i) => (
                    <option key={i} value={i}>
                      {i + 1}. {parts[c.kind].name}
                    </option>
                  ))}
                </select>
                <button
                  aria-label="Remove component"
                  className="ml-auto rounded p-1.5 text-stone-500 hover:bg-red-50 hover:text-red-600"
                  onClick={() => {
                    setTarget(null);
                    select(0);
                    change({
                      ...project,
                      components: components.filter((_, i) => i !== selected),
                    });
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {current.pins.map((n, j) => (
                  <label key={j} className="flex items-center gap-2">
                    {parts[current.kind].ports[j]}
                    <select
                      aria-label={parts[current.kind].ports[j] + " pin"}
                      className="rounded-md border border-stone-200 p-1"
                      value={n ?? ""}
                      onChange={(e) =>
                        wire(
                          { index: selected, port: j },
                          e.target.value === "" ? null : Number(e.target.value),
                        )
                      }
                    >
                      <option value="">Open</option>
                      {available(board, current.kind).map((p) => (
                        <option
                          key={p}
                          value={p}
                          disabled={
                            components.some((c) => c.pins.includes(p)) &&
                            p !== n
                          }
                        >
                          {pinName(board, p)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button
                  className="inline-flex items-center gap-1 text-teal-700"
                  onClick={() =>
                    setTarget(target ? null : { index: selected, port: 0 })
                  }
                >
                  {target ? (
                    <>
                      <CircleX size={13} />
                      Cancel wire
                    </>
                  ) : (
                    <>
                      <Check size={13} />
                      Rewire
                    </>
                  )}
                </button>
              </div>
              <p className={issue ? "text-red-700" : "text-stone-500"}>
                {issue ||
                  (target
                    ? "Choose a board pin to connect this wire."
                    : parts[current.kind].help)}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
