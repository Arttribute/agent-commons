import {
  HardwareDefs,
  PartArt,
} from "../../../commons-courses/components/code-lab/hardware";
import type { Part } from "@/lib/electronics";

export function BenchDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" className="absolute">
      <HardwareDefs />
      <defs>
        <linearGradient id="wire-shrink" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#142333" />
          <stop offset=".12" stopColor="#364c5c" />
          <stop offset=".48" stopColor="#233243" />
          <stop offset=".92" stopColor="#152132" />
          <stop offset="1" stopColor="#091724" />
        </linearGradient>
        <radialGradient id="wire-lens" cx="38%" cy="36%">
          <stop stopColor="#63deef" />
          <stop offset=".25" stopColor="#264c68" />
          <stop offset=".66" stopColor="#17324c" />
          <stop offset="1" stopColor="#080d1b" />
        </radialGradient>
      </defs>
    </svg>
  );
}
const repeat = (n: number) => Array.from({ length: n }, (_, i) => i);
type Socket = { id: string; x: number; y: number; right: boolean };
export function hardwareType(part: Part) {
  const kind = part.device?.kind;
  if (part.detail === "range" && !kind) return "range";
  if (part.detail === "optic") return "camera";
  if (part.detail?.startsWith("bus")) return "serial";
  if (part.detail === "micro") return "servo";
  if (kind === "hub" && part.contacts?.some((c) => c.role === "bus"))
    return "adapter";
  if (kind) return kind;
  if (part.detail === "battery") return "battery";
  const pins = new Set(part.contacts?.map((p) => p.pin ?? p.id));
  if (pins.has("STOP")) return "switch";
  if (pins.has("IMU")) return "sensor";
  if (pins.has("VIN") && pins.has("VOUT")) return "regulator";
  if (pins.has("INPUT") && pins.has("EN")) return "distribution";
  if (pins.has("PWI")) return "driver";
  if (pins.has("DATA") && pins.has("SLA")) return "adapter";
  if (part.detail === "processor") return "controller";
  return "board";
}
function IC({
  x,
  y,
  n = 7,
  rotate = 0,
}: {
  x: number;
  y: number;
  n?: number;
  rotate?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`}>
      {repeat(n).map((i) => (
        <rect
          key={i}
          x="-25"
          y={(i - (n - 1) / 2) * 6 - 1.5}
          width="50"
          height="3"
          fill="#d8dcd9"
        />
      ))}
      <rect
        x="-19"
        y={-n * 3 - 2}
        width="38"
        height={n * 6 + 4}
        fill="#151d26"
        rx="3"
        stroke="#0c151f"
        strokeWidth="2"
      />
      <path d={`M-16 ${2 - n * 3}h32`} stroke="#4b555a" strokeWidth="1.5" />
      <circle cx="-12" cy={7 - n * 3} r="2.4" fill="#7e8d91" />
    </g>
  );
}
function Leads({
  socket: s,
  colors,
  to,
  spread = 12,
}: {
  socket: Socket;
  colors: string[];
  to: number;
  spread?: number;
}) {
  return (
    <>
      {colors.map((color, i) => {
        const v = i - (colors.length - 1) / 2;
        return (
          <path
            key={i}
            d={`M${s.x} ${s.y + v * 6} C${(s.x + to) / 2} ${s.y + v * 6} ${(s.x + to) / 2} ${s.y + v * spread} ${to} ${s.y + v * spread}`}
            stroke={color}
            strokeWidth="4.6"
            fill="none"
            strokeLinecap="round"
          />
        );
      })}
      <rect
        x={s.x - 10}
        y={s.y - 11}
        width="20"
        height="22"
        rx="3"
        fill="#202836"
        stroke="#576472"
        strokeWidth="1.5"
      />
    </>
  );
}

// All artwork shares the conductor coordinates used by hit testing. A keyed
// plug has one grip. Selecting its cable exposes the individual contacts.
export function Hardware({
  part,
  signal = 0,
  height: h,
  pads,
  powered,
}: {
  part: Part;
  signal?: number;
  height: number;
  pads: Socket[];
  powered: boolean;
}) {
  const kind = hardwareType(part),
    p = pads[0],
    y = h / 2,
    dx = p.right ? -1 : 1;
  const drive = kind === "servo";
  const battery = kind === "battery" || kind === "supply";
  const title = part.device?.part;
  const col =
    kind === "controller"
      ? "#166544"
      : kind === "distribution"
        ? "#963935"
        : kind === "adapter"
          ? "#224570"
          : kind === "sensor"
            ? "#5a408a"
            : kind === "regulator"
              ? "#1958a1"
              : kind === "driver"
                ? "#16478a"
                : kind === "esc"
                  ? "#243344"
                  : kind === "receiver"
                    ? "#333d4e"
                    : kind === "camera"
                      ? "#18734a"
                      : "#067377";
  const cam = kind === "camera" || title === "XIAO ESP32S3 Sense";
  const sig = ["#4b3028", "#ec4847", "#f7b329"];
  const copper = "#fbbf55";
  const chipY = kind === "driver" ? y * 0.82 : y;
  const main = () => {
    if (drive && pads.length === 1) {
      return (
        <>
          <g transform={`translate(103 ${y + 5})`}>
            <PartArt kind="servo" value={90 + signal * 0.6} />
          </g>
          {sig.map((stroke, i) => (
            <path
              key={i}
              d={`M${77 + 26 * i} ${y + 39}V${y + 50}Q${77 + 26 * i} ${y + 61 + 5 * i} ${77 + 26 * i - 10 * dx} ${y + 61 + 5 * i}H${p.x + dx * (26 + 6 * i)}Q${p.x + dx * (17 + 6 * i)} ${y + 61 + 5 * i} ${p.x + dx * (17 + 6 * i)} ${y + 47}V${y + 15}Q${p.x + dx * (17 + 6 * i)} ${y - 6 + 6 * i} ${p.x} ${y - 6 + 6 * i}`}
              fill="none"
              stroke={stroke}
              strokeWidth="4.6"
            />
          ))}
          <rect
            x={p.x - 9}
            y={p.y - 12}
            width="19"
            height="24"
            rx="3"
            fill="#1b242c"
          />
        </>
      );
    }
    if (kind === "range" && pads.length === 1)
      return (
        <>
          <path
            d={`M${p.x} ${y}v54H139`}
            stroke="#b6bcc0"
            strokeWidth="7"
            fill="none"
          />
          <g transform={`translate(103 ${y})`}>
            <PartArt kind="sonar" />
          </g>
        </>
      );
    if (battery && pads.length <= 2)
      return (
        <>
          {pads.map((pin, i) => (
            <Leads
              key={i}
              socket={pin}
              colors={
                pads.length === 1
                  ? ["#de3730", "#212933"]
                  : [i ? "#212933" : "#de3730"]
              }
              to={pin.right ? 151 : 55}
              spread={24}
            />
          ))}
          <g transform={`translate(${p.right ? 91 : 115} ${y})`}>
            <rect
              x="-72"
              y="-42"
              width="144"
              height="84"
              rx="10"
              fill="url(#wire-shrink)"
              stroke="#0c1822"
              strokeWidth="2"
            />
            {[-1, 1].map((s) => (
              <path
                key={s}
                d={`M${s * 60} -40v80`}
                stroke="#0c1724"
                strokeWidth="5"
              />
            ))}
            <rect
              x="-50"
              y="-32"
              width="100"
              height="64"
              rx="4"
              fill={kind === "battery" ? "#e8aa39" : "#e6e9e9"}
            />
            <path d="M-50 -29h100v12h-100z" fill="#284555" />
            <text
              y="7"
              fontWeight="750"
              fontSize="23"
              fill="#16202c"
              textAnchor="middle"
            >
              {part.device?.volts
                ? part.device.volts + " V"
                : kind === "battery"
                  ? "BAT"
                  : "DC"}
            </text>
            <text
              y="23"
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill="#243546"
            >
              {part.device?.amps ? part.device.amps + " A" : "−   DC   +"}
            </text>
          </g>
        </>
      );
    if (kind === "switch" && pads.length <= 2)
      return (
        <>
          {pads.map((s, i) => (
            <Leads
              key={i}
              socket={s}
              colors={
                pads.length === 1
                  ? ["#353842", "#bc3838"]
                  : [i ? "#353842" : "#bc3838"]
              }
              to={103}
            />
          ))}
          <g transform={`translate(103 ${y})`}>
            <circle r="55" fill="#efbf33" stroke="#34353c" strokeWidth="3" />
            <circle r="43" fill="#a8201e" stroke="#25252c" strokeWidth="5" />
            <circle
              cy="-5"
              r="38"
              fill="#e7463c"
              stroke="#fb8271"
              strokeWidth="2"
            />
            <path
              d="M-29-12 Q-23-32 3-34"
              stroke="#ffaea1"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <text
              y="0"
              textAnchor="middle"
              fill="white"
              fontSize="14"
              fontWeight="bold"
            >
              STOP
            </text>
          </g>
        </>
      );
    if (kind === "motor" && pads.length === 1)
      return (
        <>
          <Leads
            socket={p}
            colors={["#ce4a33", "#222e3b", "#dcac39"]}
            to={103}
            spread={36}
          />
          <g transform={`translate(103 ${y})`}>
            <circle
              r="53"
              fill="url(#cl-case)"
              stroke="#132132"
              strokeWidth="2"
            />
            {repeat(12).map((i) => (
              <rect
                key={i}
                transform={`rotate(${30 * i})`}
                x="-6"
                y="-46"
                width="12"
                height="28"
                rx="5"
                fill="#da8034"
                stroke="#302425"
                strokeWidth="2"
              />
            ))}
            <g>
              <circle r="47" stroke="#768596" strokeWidth="4" fill="none" />
              {signal !== 0 && (
                <animateTransform
                  attributeName="transform"
                  type="rotate"
                  from="0"
                  to={signal > 0 ? "360" : "-360"}
                  dur={String(35 / Math.abs(signal)) + "s"}
                  repeatCount="indefinite"
                />
              )}
              {repeat(6).map((i) => (
                <path
                  key={i}
                  transform={`rotate(${60 * i})`}
                  d="M-9 4l-1-49h12l7 49"
                  fill="#b0bac3"
                />
              ))}
            </g>
            <circle r="17" fill="#202c38" />
            <circle r="9" fill="url(#cl-metal)" />
          </g>
        </>
      );
    if (kind === "serial")
      return (
        <>
          {pads.map((s, i) => (
            <Leads
              key={i}
              socket={s}
              colors={
                pads.length === 1
                  ? ["#edbe31", "#e34b32", "#1c2535"]
                  : [i % 2 ? "#e34b32" : "#edbe31", "#1c2535"]
              }
              to={s.right ? 150 : 56}
            />
          ))}
          <g transform={`translate(103 ${y})`}>
            <rect
              x="-68"
              y="-33"
              width="136"
              height="66"
              rx="4"
              fill="#2b3542"
            />
            <rect
              x="-56"
              y="-48"
              width="112"
              height="96"
              rx="7"
              fill="url(#wire-shrink)"
              stroke="#121c27"
              strokeWidth="3"
            />
            {[-1, 1].flatMap((i) =>
              [-1, 1].map((j) => (
                <circle
                  key={i + ":" + j}
                  cx={i * 46}
                  cy={j * 37}
                  r="4"
                  fill="url(#cl-metal)"
                />
              )),
            )}
            <circle
              r="32"
              cy="-7"
              fill="#c0cbd1"
              stroke="#101c23"
              strokeWidth="5"
            />
            <g transform={`translate(0 -7) rotate(${signal})`}>
              {repeat(6).map((i) => (
                <circle
                  transform={`rotate(${60 * i})`}
                  key={i}
                  cy="-21"
                  r="4"
                  fill="#202936"
                />
              ))}
              <path d="M0-30V-10" stroke={copper} strokeWidth="4" />
            </g>
            <circle r="9" cy="-7" fill="url(#cl-case)" />
            <text y="39" fill="white" textAnchor="middle" fontSize="11">
              BUS
            </text>
          </g>
        </>
      );
    return (
      <>
        <rect
          x="2"
          y="0"
          width="202"
          height={h}
          fill={col}
          rx="8"
          stroke="#122e3c"
          strokeWidth="2"
        />
        {[-1, 1].flatMap((i) =>
          [-1, 1].map((j) => (
            <circle
              key={i + ":" + j}
              cx={103 + 87 * i}
              cy={y + j * (y - 13)}
              r="5"
              fill="#172432"
              stroke="#eac276"
              strokeWidth="3"
            />
          )),
        )}
        {pads.map(({ x, y: py, right }, i) => (
          <path
            key={i}
            d={`M${x} ${py}h${(right ? -1 : 1) * (39 + (i % 3) * 4)}L103 ${chipY + (py - y) * 0.32}`}
            fill="none"
            stroke="#a7e4d9"
            opacity=".4"
            strokeWidth="1.5"
          />
        ))}
        <path
          d={`M54 17H152M54 ${h - 17}H152`}
          stroke="#efffff"
          opacity=".54"
        />
        <circle
          cx="38"
          cy="13"
          r="4"
          fill={powered ? "#a9fd67" : "#567475"}
          stroke="#28343e"
        />
        {kind === "driver" && h > 235 && (
          <>
            <rect
              x="71"
              y="32"
              width="64"
              height="44"
              rx="2"
              fill="#5cabb1"
              stroke="#9ee6e0"
              strokeWidth="3"
            />
            {[87, 119].map((x) => (
              <g key={x}>
                <circle cx={x} cy="54" r="10" fill="url(#cl-metal)" />
                <path
                  d={`M${x - 6} 60l12-12`}
                  stroke="#455c62"
                  strokeWidth="2"
                />
              </g>
            ))}
            {[-20, 20].map((t) => (
              <g key={t}>
                <circle cx={103 + t} cy={h - 77} r="17" fill="#151e29" />
                <circle cx={103 + t} cy={h - 77} r="13" fill="url(#cl-metal)" />
              </g>
            ))}
            <text
              x="103"
              y={h - 35}
              fontSize="14"
              fill="white"
              textAnchor="middle"
            >
              PCA9685
            </text>
          </>
        )}
        {!cam && kind === "controller" && (
          <g transform={`translate(103 ${y})`}>
            <rect
              x="-61"
              y="-39"
              rx="3"
              width="31"
              height="78"
              fill="#102d34"
            />
            {repeat(20).map((i) => (
              <g
                key={i}
                transform={`translate(${-57 + 6 * (i % 5)} ${-32 + 20 * Math.floor(i / 5)})`}
              >
                <rect width="3" height="13" fill={copper} />
              </g>
            ))}
            {[-1, 1].map((s) => (
              <rect
                key={s}
                x="-29"
                y={s * 33 - 10}
                width="50"
                height="20"
                rx="2"
                fill="url(#cl-metal)"
                stroke="#324b52"
              />
            ))}
            {h >= 148 &&
              repeat(2).map((i) => (
                <g key={i} transform={`translate(-31 ${i ? y - 24 : 2 - y})`}>
                  <rect width="62" height="22" fill="#162526" rx="3" />
                  {repeat(10).map((j) => (
                    <path
                      key={j}
                      d={`M${j * 6 + 4} 4v4m0 5v4`}
                      stroke={copper}
                      strokeWidth="3"
                    />
                  ))}
                </g>
              ))}
          </g>
        )}
        {cam ? (
          <g transform={`translate(103 ${y})`}>
            <path d="M-22-29v-12h44v12" stroke={copper} strokeWidth="6" />
            <rect
              x="-32"
              y="-32"
              width="64"
              height="64"
              rx="6"
              fill="#0e1620"
            />
            <circle r="29" fill="#1a242f" stroke="#8299a7" strokeWidth="2" />
            <circle
              r="22"
              fill="url(#wire-lens)"
              stroke="#0c1523"
              strokeWidth="4"
            />
            <ellipse
              cx="-9"
              cy="-10"
              rx="6"
              ry="4"
              fill="#e7ffff"
              opacity=".8"
            />
          </g>
        ) : kind === "regulator" ? (
          <g transform={`translate(103 ${y})`}>
            <rect
              x="-22"
              y="-22"
              width="44"
              height="44"
              rx="6"
              fill="#1b232c"
              stroke="#121928"
              strokeWidth="3"
            />
            <circle r="17" fill="#373c40" />
            <text y="5" fontSize="12" textAnchor="middle" fill="#c3cdca">
              DC
            </text>
            {[-1, 1].map((s) => (
              <g key={s} transform={`translate(${s * 32} ${s * 28})`}>
                <circle r="15" fill="#101726" />
                <circle r="12" fill="url(#cl-metal)" />
                <path d="M-7 0h14M0-7v14" stroke="#586674" strokeWidth="2" />
              </g>
            ))}
          </g>
        ) : kind === "distribution" ? (
          <g transform={`translate(103 ${y})`}>
            {repeat(4).map((i) => (
              <g key={i} transform={`translate(-29 ${i * 21 - 41})`}>
                <rect width="58" height="18" rx="3" fill="#2d333f" />
                <rect
                  x="10"
                  y="2"
                  width="38"
                  height="14"
                  rx="3"
                  fill="#edb159"
                />
                <path
                  d="M14 9h8l4-3 6 6 4-3h8"
                  fill="none"
                  stroke="#904f31"
                  strokeWidth="2"
                />
              </g>
            ))}
          </g>
        ) : (
          <>
            <IC
              x={103}
              y={chipY}
              n={kind === "driver" && h > 220 ? 14 : 6}
              rotate={kind === "sensor" ? 45 : 0}
            />
            {kind === "sensor" && (
              <g transform={`translate(144 ${y}) scale(.8)`}>
                <path
                  d="M0-24v42h23m-29-35 6-7 6 7m10 28 7 7-7 7"
                  stroke="white"
                  strokeWidth="2"
                />
                <circle cy="18" r="5" fill="white" />
                <text x="-8" y="-12" fill="#fff" fontSize="11" textAnchor="end">
                  Y
                </text>
                <text y="32" x="18" fill="#fff" fontSize="11">
                  X
                </text>
              </g>
            )}
            {kind === "adapter" && (
              <g transform={`translate(103 ${y})`}>
                <rect
                  x="-23"
                  y="-50"
                  width="46"
                  height="23"
                  fill="url(#cl-metal)"
                  rx="5"
                />
                <rect
                  x="-17"
                  y="-46"
                  width="34"
                  height="13"
                  rx="6"
                  fill="#121428"
                />
                {repeat(4).map((i) => (
                  <rect
                    key={i}
                    x={i * 13 - 24}
                    y="26"
                    width="10"
                    height="6"
                    fill={copper}
                  />
                ))}
              </g>
            )}
          </>
        )}
        {kind === "esc" &&
          [-1, 1].map((s) => (
            <g key={s} transform={`translate(${103 + s * 37} ${y})`}>
              {repeat(3).map((i) => (
                <rect
                  key={i}
                  x="-7"
                  y={i * 19 - 26}
                  width="14"
                  height="15"
                  rx="2"
                  fill="#101c26"
                  stroke="#bcbeb4"
                />
              ))}
            </g>
          ))}
        {kind === "receiver" && (
          <path
            d={`M114 0v-4q0-4 8-4h70`}
            fill="none"
            stroke="#172633"
            strokeWidth="5"
          />
        )}
        {pads.map((s, i) => {
          const plug = part.contacts?.find((c) => c.id === s.id);
          const label =
            plug?.pin?.match(/^PWM (\d+)/)?.[1] ??
            (s.id.length > 6 ? s.id.slice(-6) : s.id);
          return (
            <g key={i} transform={`translate(${s.x} ${s.y})`}>
              <rect
                x="-10"
                y="-10"
                width="20"
                height="20"
                rx="2"
                fill="#17212c"
                stroke="#374352"
              />
              <text
                x={s.right ? -15 : 15}
                y="4"
                fontWeight="600"
                textAnchor={s.right ? "end" : "start"}
                fontSize={label.length > 5 ? 10 : 12}
                fill="#fff"
              >
                {label}
              </text>
            </g>
          );
        })}
      </>
    );
  };
  return (
    <svg
      width="206"
      height={h}
      viewBox={`0 0 206 ${h}`}
      fill="none"
      aria-hidden="true"
      style={{ overflow: "visible" }}
    >
      {main()}
    </svg>
  );
}
