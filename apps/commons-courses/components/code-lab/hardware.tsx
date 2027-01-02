import { type Kind, type Board, parts } from "../../lib/code-lab/project";
import { boardPins, leadPositions } from "./geometry";
export function HardwareDefs() {
  return (
    <defs>
      <linearGradient id="cl-metal">
        <stop stopColor="#75818c" />
        <stop offset=".2" stopColor="#e5ebed" />
        <stop offset=".6" stopColor="#c0c9ca" />
        <stop offset=".91" stopColor="#eef1ee" />
        <stop offset="1" stopColor="#677680" />
      </linearGradient>
      <linearGradient id="cl-red">
        <stop stopColor="#8c1e21" />
        <stop offset=".28" stopColor="#ff5144" />
        <stop offset=".55" stopColor="#ee3029" />
        <stop offset="1" stopColor="#a00616" />
      </linearGradient>
      <radialGradient id="cl-glow">
        <stop stopColor="#fff799" />
        <stop offset=".4" stopColor="#ff5731" stopOpacity=".7" />
        <stop offset="1" stopColor="#ff3621" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="cl-case" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#394756" />
        <stop offset="1" stopColor="#19232c" />
      </linearGradient>
      <linearGradient id="cl-pcb" x1="0" y1="0" x2=".85" y2="1">
        <stop stopColor="#038392" />
        <stop offset=".58" stopColor="#06738b" />
        <stop offset="1" stopColor="#095c79" />
      </linearGradient>
      <linearGradient id="cl-ceramic" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#b9956a" />
        <stop offset=".34" stopColor="#ffebbc" />
        <stop offset="1" stopColor="#b88c5b" />
      </linearGradient>
    </defs>
  );
}
function Chip({ width = 48, pins = 14 }: { width?: number; pins?: number }) {
  const height = pins * 10 + 6;
  return (
    <g>
      {[-1, 1].map((s) => (
        <g key={s}>
          {Array.from({ length: pins }, (_, i) => (
            <rect
              key={i}
              x={(s * width) / 2 - 6}
              y={9 + i * 10 - height / 2 - 3}
              width={12}
              height={6}
              rx={1}
              fill="url(#cl-metal)"
            />
          ))}
        </g>
      ))}
      <rect
        x={-width / 2}
        y={-height / 2}
        width={width}
        height={height}
        rx="3"
        fill="#12212c"
      />
      <rect
        x={3 - width / 2}
        y={3 - height / 2}
        width={width - 6}
        height={height - 6}
        rx="2"
        fill="#26343c"
      />
      <circle cx={10 - width / 2} cy={10 - height / 2} r="3" fill="#12232c" />
    </g>
  );
}
export function BoardArt({
  board,
  schematic,
}: {
  board: Board;
  schematic: boolean;
}) {
  const pico = board === "pico",
    width = pico ? 140 : 246;
  return (
    <g className="select-none" fontFamily="ui-monospace,monospace">
      <rect
        x={-width / 2}
        y="-182"
        width={width}
        height="364"
        fill={schematic ? "#fff" : pico ? "#217853" : "url(#cl-pcb)"}
        rx={schematic ? 1 : 10}
        stroke={pico ? "#185c42" : "#0d5265"}
        strokeWidth="2"
      />
      {!schematic && (
        <>
          {[-1, 1].map((s) => (
            <g key={s}>
              {[-1, 1].map((t) => (
                <circle
                  key={t}
                  cx={(width / 2 - 15) * s}
                  cy={172 * t}
                  r="5"
                  stroke="#dcc585"
                  strokeWidth="2"
                  fill="#f8f9f7"
                />
              ))}
              {Array.from({ length: 7 }, (_, j) => (
                <path
                  key={j}
                  d={
                    "M" +
                    s * (width / 2 - 14) +
                    " " +
                    (38 + j * 14) +
                    " h" +
                    -s * (pico ? 8 : 19) +
                    " l" +
                    -s * 13 +
                    " -15 V" +
                    (-60 + j * 6)
                  }
                  stroke="#8df2d8"
                  opacity=".15"
                  fill="none"
                />
              ))}
            </g>
          ))}
          <g transform={pico ? "translate(0 -171)" : "translate(42 -173)"}>
            <rect
              x="-31"
              y="-34"
              width="62"
              height={pico ? 40 : 71}
              rx="4"
              fill="url(#cl-metal)"
              stroke="#697980"
              strokeWidth="2"
            />
            <path
              d="M-25-30H25M-25-27H25"
              stroke="white"
              strokeWidth="2"
              opacity=".9"
            />
            <path
              d="M-27-20h10v8h-10m54 0H17v-8h10"
              stroke="#808e9a"
              fill="#90a2a9"
            />
            {!pico && (
              <path
                d="M-23-5v25l10 9h26l10-9V-5"
                stroke="#eff3f5"
                fill="none"
                strokeWidth="2"
              />
            )}
          </g>
          {pico ? (
            <>
              <g transform="rotate(45) scale(.60)">
                <Chip pins={5} width={49} />
              </g>
              <g transform="translate(0 75) scale(.75)">
                <Chip width={26} pins={3} />
              </g>
              <rect
                x="-15"
                y="-126"
                width="30"
                height="25"
                rx="4"
                fill="#dfe6e5"
              />
              <circle cy="-114" r="8" fill="white" stroke="#848c91" />
              <text fill="white" fontSize="9" textAnchor="middle" y="-86">
                BOOTSEL
              </text>
              <text y="5" fontSize="9" textAnchor="middle" fill="#afbdc4">
                RP2040
              </text>
            </>
          ) : (
            <>
              <g transform="translate(-57 -155)">
                <rect
                  x="-24"
                  y="-31"
                  width="48"
                  height="68"
                  rx="5"
                  fill="url(#cl-case)"
                  stroke="#121b21"
                  strokeWidth="2"
                />
                <path
                  d="M-20-15H20M-20 20H20"
                  stroke="#606b72"
                  strokeWidth="4"
                />
                <rect
                  x="-21"
                  y="-35"
                  width="42"
                  height="9"
                  fill="#0d1720"
                  rx="2"
                />
              </g>
              <rect
                x="-14"
                y="-166"
                width="19"
                height="21"
                rx="1"
                fill="#c8d0d4"
              />
              <circle cx="-4" cy="-156" r="6.5" fill="#da4b40" />
              <text
                x="-7"
                y="-135"
                fontSize="9"
                fill="white"
                textAnchor="middle"
              >
                RESET
              </text>
              {[-61, -28].map((x) => (
                <g key={x}>
                  <circle cx={x} cy="-90" r="15" fill="#23323a" />
                  <circle cx={x} cy="-92" r="13" fill="url(#cl-metal)" />
                  <path
                    d={"M" + (x - 7) + "-92h14m-7-7v14"}
                    stroke="#98a5a7"
                    strokeWidth="1.5"
                  />
                </g>
              ))}
              <g transform="translate(22 -82) rotate(45) scale(.82)">
                <Chip width={35} pins={3} />
              </g>
              <rect
                x="-57"
                y="-35"
                width="16"
                height="39"
                rx="8"
                fill="url(#cl-metal)"
                stroke="#98a5a7"
              />
              <g transform="translate(27 64)">
                <Chip />
                <text
                  transform="rotate(90)"
                  fill="#879ba3"
                  textAnchor="middle"
                  y="4"
                  fontSize="11"
                >
                  ATmega328P
                </text>
              </g>
              <g transform="translate(-42 70)">
                <Chip pins={4} width={31} />
              </g>
              {Array.from({ length: 6 }, (_, i) => (
                <rect
                  key={i}
                  x={-57 + (i % 3) * 14}
                  y={123 + Math.floor(i / 3) * 13}
                  width="11"
                  height="11"
                  rx="1"
                  stroke="#1c3036"
                  strokeWidth="3"
                  fill="#c6b487"
                />
              ))}
              {["L", "TX", "RX", "ON"].map((label, i) => (
                <g
                  key={label}
                  transform={"translate(61 " + (-121 + 20 * i) + ")"}
                >
                  <rect
                    x="-3"
                    y="-3"
                    width="7"
                    height="7"
                    fill={i === 3 ? "#b2f35d" : "#d5af5a"}
                  />
                  <text x="-7" y="3" fontSize="9" fill="white" textAnchor="end">
                    {label}
                  </text>
                </g>
              ))}
            </>
          )}
        </>
      )}
      <g
        fontWeight="bold"
        fontSize={pico ? 13 : 22}
        letterSpacing="1"
        textAnchor="middle"
        fill={schematic ? "#1d3f51" : "#fff"}
      >
        <text
          x={pico || schematic ? 0 : -36}
          y={schematic ? 0 : pico ? 118 : 32}
        >
          {pico ? "PICO" : "UNO"}
        </text>
      </g>
      {boardPins(board).map(({ id, x, y, dx }) => (
        <g key={id} transform={"translate(" + x + " " + y + ")"}>
          <rect
            x="-8"
            y="-8.5"
            width="16"
            height="17"
            fill={schematic ? "#e2e8f0" : "#192831"}
          />
          <text
            x={dx * -12}
            y="4"
            fontWeight="600"
            fontSize={pico ? 9 : 11}
            fill={schematic ? "#2b3949" : "#f1f9f9"}
            textAnchor={dx === 1 ? "end" : "start"}
          >
            {id.startsWith("GND") ? "GND" : id}
            {!pico && ["D3", "D5", "D6", "D9", "D10", "D11"].includes(id)
              ? "~"
              : ""}
          </text>
        </g>
      ))}
    </g>
  );
}
function Schematic({ kind }: { kind: Kind }) {
  return (
    <g fill="none" stroke="#293949" strokeWidth="3" strokeLinejoin="round">
      {kind === "resistor" ? (
        <path d="M-55 0H-30l5-10 10 20 10-20 10 20 10-20 10 20 5-10H55" />
      ) : kind === "led" ? (
        <>
          <path d="M-14 61V0H14V61M-9-12L9 0-9 12ZM10-12V12" fill="#fff" />
          <path d="M-4-16l16-13h-7m7 0v7M7-12l16-13h-7m7 0v7" />
        </>
      ) : (
        <>
          <rect x="-43" y="-30" width="86" height="60" fill="#fff" />
          <text
            y="4"
            fontSize="12"
            textAnchor="middle"
            fill="#293949"
            stroke="none"
          >
            {parts[kind].name}
          </text>
        </>
      )}
    </g>
  );
}
export function PartArt({
  ohms,
  kind,
  value = 0,
  schematic = false,
}: {
  kind: Kind;
  ohms?: number;
  value?: number;
  schematic?: boolean;
}) {
  if (kind === "breadboard")
    return (
      <g>
        <rect
          x="-122"
          y="-114"
          rx="6"
          width="244"
          height="228"
          fill="#eff1f2"
          stroke="#aeb8be"
          strokeWidth="2"
        />
        <path d="M-119 0H119" stroke="#c6cdd0" strokeWidth="14" />
        <path d="M-119 6H119" stroke="#fff" strokeWidth="2" />
        {Array.from({ length: 10 }, (_, i) => (
          <g key={i} fontSize="10" textAnchor="middle" fill="#53616a">
            <text x={(i - 4.5) * 20} y="-100">
              {i + 1}
            </text>
            <text x={(i - 4.5) * 20} y="108">
              {i + 1}
            </text>
            <text x="-111" y={(i - 4.5) * 17 + (i < 5 ? -12 : 12) + 3}>
              {"ABCDEFGHIJ"[i]}
            </text>
            <text x="111" y={(i - 4.5) * 17 + (i < 5 ? -12 : 12) + 3}>
              {"ABCDEFGHIJ"[i]}
            </text>
            {[-1, 1].map((side) => (
              <path
                key={side}
                d={"M" + (i - 4.5) * 20 + " " + side * 20 + "v" + side * 70}
                stroke={schematic ? "#607986" : "#d9dfe1"}
                strokeWidth={schematic ? 3 : 12}
                strokeLinecap="round"
              />
            ))}
          </g>
        ))}
        {leadPositions.breadboard.map(([x, y], i) => (
          <rect
            x={x - 4}
            y={y - 4}
            width="8"
            height="8"
            rx="1"
            fill="#465662"
            key={i}
          />
        ))}
      </g>
    );
  return (
    <g>
      {leadPositions[kind].map(([x, y], j) => (
        <path
          key={j}
          d={
            "M" +
            x +
            " " +
            y +
            " L" +
            (kind === "resistor" ? 0 : kind === "button" ? x / 2 : x) +
            " " +
            (kind === "button" ? y : 0)
          }
          stroke={schematic ? "#293949" : "#909b9f"}
          strokeWidth={schematic ? 2.5 : 5}
          strokeLinecap="round"
        />
      ))}
      {schematic ? (
        <Schematic kind={kind} />
      ) : kind === "led" ? (
        <>
          <path
            d="M-14 17V-11H-2L9 2H14V18"
            fill="#c4abad"
            stroke="#8b6562"
            strokeWidth="4"
          />
          <path
            d="M-24 14V-12a24 24 0 0 1 48 0V14Z"
            fill="url(#cl-red)"
            opacity=".86"
            stroke="#aa2527"
            strokeWidth="2"
          />
          <rect
            x="-28"
            y="11"
            width="56"
            height="10"
            rx="3"
            fill="url(#cl-red)"
            stroke="#9b2126"
          />
          <path
            d="M-15 0V-12q0-12 10-15"
            stroke="#fff"
            strokeOpacity=".74"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
          {value > 0 && (
            <g opacity={Math.sqrt(value / 100)}>
              <circle r="59" cy="-5" fill="url(#cl-glow)" />
              <circle cy="-6" r="14" fill="#ffed8d" />
            </g>
          )}
        </>
      ) : kind === "resistor" ? (
        <>
          <path
            d="M-32-6 Q-29-14-19-10 H19 Q29-14 32-6 V6 Q29 14 19 10H-19Q-29 14-32 6Z"
            fill="url(#cl-ceramic)"
            stroke="#91754c"
          />
          {ohms && ohms !== 220 ? (
            <text
              textAnchor="middle"
              y={4}
              fontSize={Math.min(11, 75 / (String(ohms).length + 1))}
              fontWeight={600}
              fill="#34230f"
            >
              {ohms}Ω
            </text>
          ) : (
            ["#d2312b", "#d2312b", "#74422c", "#b89a36"].map((c, i) => (
              <rect
                key={i}
                x={[-24, -14, -4, 18][i]}
                y="-10"
                width="5"
                height="20"
                fill={c}
              />
            ))
          )}
        </>
      ) : kind === "button" ? (
        <>
          <rect
            x="-33"
            y="-31"
            width="66"
            height="62"
            rx="6"
            fill="url(#cl-case)"
          />
          <rect
            x="-30"
            y="-29"
            width="60"
            height="56"
            rx="5"
            stroke="#6e7880"
            fill="url(#cl-metal)"
          />
          {[-22, 22].flatMap((x) =>
            [-20, 20].map((y) => (
              <circle key={x + "-" + y} cx={x} cy={y} r="3.5" fill="#35414b" />
            )),
          )}
          <circle r="20" fill="#172027" />
          <circle
            cy={value ? 0 : -3}
            r="17"
            fill={value ? "#139b7d" : "#404953"}
            stroke="#202a34"
            strokeWidth="2"
          />
        </>
      ) : kind === "dial" ? (
        <>
          <rect x="-35" y="-22" width="70" height="59" rx="5" fill="#115b86" />
          <circle r="34" fill="url(#cl-metal)" stroke="#4e5d67" />
          <circle r="26" fill="#2f3c49" stroke="#171e26" strokeWidth="3" />
          <path
            d="M0-4V-21"
            stroke="#fff"
            strokeWidth="5"
            strokeLinecap="round"
            transform={"rotate(" + (value * 2.7 - 135) + ")"}
          />
        </>
      ) : kind === "supply" ? (
        <>
          <rect x={-53} y={-35} width={106} height={70} rx={8} fill="#273346" />
          <text
            y={-9}
            textAnchor="middle"
            fill="#fff"
            fontSize={13}
            fontWeight={600}
          >
            EXT 5 V
          </text>
          <circle cx={-24} cy={14} r={11} fill="#da402a" />
          <circle cx={24} cy={14} r={11} fill="#101821" />
          <g fill="#fff" textAnchor="middle" fontSize={15}>
            <text x={-24} y={19}>
              +
            </text>
            <text x={24} y={19}>
              −
            </text>
          </g>
        </>
      ) : kind === "sonar" ? (
        <>
          <rect
            x="-76"
            y="-38"
            width="152"
            height="76"
            rx="4"
            fill="#1353a0"
            stroke="#10386a"
            strokeWidth="2"
          />
          {[-40, 40].map((x) => (
            <g key={x} transform={"translate(" + x + " -5)"}>
              <circle r="30" fill="url(#cl-metal)" />
              <circle r="24" fill="#1e2c37" stroke="#899396" strokeWidth="3" />
              <circle
                r="15"
                fill="#101d22"
                stroke="#62747e"
                strokeWidth="4"
                strokeDasharray="2 2"
              />
            </g>
          ))}
          <text
            textAnchor="middle"
            y="34"
            fill="#fff"
            fontSize="9"
            fontWeight="600"
          >
            VCC · TRIG · ECHO · GND
          </text>
        </>
      ) : kind === "buzzer" ? (
        <>
          <circle
            r="38"
            fill="url(#cl-case)"
            stroke="#151b24"
            strokeWidth="2"
          />
          <circle r="34" fill="none" stroke="#4b5663" />
          <circle r="10" fill="#141b21" />
          <circle r="7" fill="#9f804b" />
          {value > 0 && (
            <path
              d="M16-10q10 10 0 20M24-17q15 17 0 34M-16-10q-10 10 0 20M-24-17q-15 17 0 34"
              fill="none"
              stroke="#ffd169"
              strokeWidth="3"
            />
          )}
        </>
      ) : kind === "servo" ? (
        <>
          <rect x="-63" y="-16" width="126" height="32" rx="5" fill="#214686" />
          <rect
            x="-50"
            y="-33"
            width="100"
            height="68"
            rx="5"
            fill="#225da4"
            stroke="#184c8a"
            strokeWidth="3"
          />
          <circle r="23" fill="#0d3672" />
          <g transform={"rotate(" + (value - 90) + ")"}>
            <path
              d="M-8 5L-6-46a6 6 0 0 1 12 0L8 5Z"
              fill="white"
              stroke="#adbcc6"
            />
            {[20, 28, 36, 44].map((n) => (
              <circle key={n} cy={-n} r="2.5" fill="#738ca1" />
            ))}
          </g>
          <circle r="9" fill="#fff" />
          <circle r="5" fill="url(#cl-metal)" />
        </>
      ) : (
        <>
          <rect
            x="-49"
            y="-30"
            width="87"
            height="60"
            rx="11"
            fill="url(#cl-metal)"
            stroke="#71828d"
            strokeWidth="2"
          />
          <rect x="-54" y="-23" width="10" height="46" rx="4" fill="#385268" />
          <path d="M-34-20H12" stroke="#eff7fb" strokeWidth="5" />
          <circle
            cx="28"
            r="32"
            fill="#354558"
            stroke="#87959e"
            strokeWidth="5"
          />
          <g transform="translate(28 0)">
            <g>
              {value > 0 && (
                <animateTransform
                  attributeName="transform"
                  type="rotate"
                  from="0"
                  to="360"
                  dur={String(34 / value) + "s"}
                  repeatCount="indefinite"
                />
              )}
              <path
                stroke="#ffd35f"
                d="M0-23V23M-23 0H23"
                strokeWidth="9"
                strokeLinecap="round"
              />
            </g>
            <circle r="6" fill="#fff3c7" />
          </g>
        </>
      )}
      {["led", "motor", "buzzer"].includes(kind) && (
        <g fill="#36475b" fontSize="16" fontWeight="bold" textAnchor="middle">
          <text x="-29" y="47">
            +
          </text>
          <text x="29" y="47">
            −
          </text>
        </g>
      )}
    </g>
  );
}
