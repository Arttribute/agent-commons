import { designSchema, type SketchDesign, type Design } from "./designs.ts";

// Normalize optional properties exactly as they round-trip through Library.
const parseStarter = (value: Design) =>
  designSchema.parse(JSON.parse(JSON.stringify(value)));
export const starts = {
  sketch: ["Sketchbook", "Freehand, notes and diagrams"],
  erd: ["Entity relationship diagram", "Tables, keys and links"],
  flow: ["Flowchart", "Steps and decisions"],
  model: ["3D model", "Build on a workplane"],
  servoBench: ["Servo bench", "XIAO Sense, PCA9685 and four FS90 servos"],
  kestrel: ["Kestrel RC plane", "Paired transmitter and fixed-wing flight"],
  ember: ["Ember RC chassis", "Drive, steer and test the four cables"],
  vento: ["Vento racer", "Open wheels, downforce and a wind tunnel"],
  swift: ["Swift quadcopter", "Four rotors, controller and flight"],
  stride: ["Stride humanoid", "20 joints, sensors and a removable shell"],
  rover: ["Rover assembly", "Explore a 14-part model"],
  circuit: ["Circuit", "Arduino Uno or Pico"],
  striker: ["Striker robot", "Four servos, range, gripper and build plans"],
  blink: ["Working LED", "Wiring, program and 3D preview"],
  cad: ["CAD drawing", "Draft in millimetres"],
  plate: ["Mounting plate", "Measured drawing with four holes"],
} as const;
export type Start = keyof typeof starts;
export const table = (
  id: string,
  x: number,
  y: number,
  text: string,
  stroke = "#3052a1",
) => ({
  id,
  x,
  y,
  w: 206,
  h: 144,
  kind: "box" as const,
  text: "@table " + text,
  font: 16,
  rough: false,
  stroke,
  fill: "#ffffff",
  width: 1.5,
  dashed: false,
});
export function boardItems(start: Start): SketchDesign["sketch"] {
  const card = (id: string, x: number, y: number, text: string) => ({
    id,
    x,
    y,
    kind: "box" as const,
    w: 160,
    h: 76,
    text,
    font: 16,
    rough: false,
    fill: "#e1f4ee",
    stroke: "#146b61",
    width: 1.5,
    dashed: false,
  });
  const link = (id: string, from: string, to: string, text: string) => ({
    ...card(id, 0, 0, text),
    kind: "arrow" as const,
    from,
    to,
    stroke: "#475569",
    fill: "none",
  });
  switch (start) {
    case "erd":
      return [
        table("users", 0, 0, "Users\nPK id\nname\nemail"),
        table(
          "orders",
          324,
          0,
          "Orders\nPK id\nFK user_id\ncreated_at",
          "#146b61",
        ),
        table(
          "lines",
          648,
          0,
          "Order items\nPK id\nFK order_id\nquantity",
          "#814192",
        ),
        link("l1", "users", "orders", "1 to many"),
        link("l2", "orders", "lines", "1 to many"),
      ];
    case "flow":
      return [
        { ...card("start", 0, 42, "New idea"), kind: "ellipse" },
        {
          ...card("choice", 250, 0, "Ready?"),
          kind: "diamond",
          h: 160,
          fill: "#fff0cd",
          stroke: "#92400e",
        },
        card("build", 520, -28, "Prototype"),
        card("learn", 520, 112, "Research"),
        link("l1", "start", "choice", ""),
        link("l2", "choice", "build", "Yes"),
        link("l3", "choice", "learn", "No"),
      ];
    default:
      return [];
  }
}
export async function starter(start: Start, title?: string): Promise<Design> {
  const name = title?.trim() || starts[start][0];
  switch (start) {
    case "erd":
    case "sketch":
    case "flow":
      return designSchema.parse({
        kind: "sketch",
        name,
        sketch: boardItems(start),
      });
    case "ember": {
      const { rcChassis } = await import(
        "../../commons-api/src/media/rc-chassis.ts"
      );
      const { radioBench } = await import(
        "../../commons-api/src/media/electronic-parts.ts"
      );
      return parseStarter(rcChassis(radioBench, name));
    }
    case "vento": {
      const { makeVento } = await import(
        "../../commons-api/src/media/vento.ts"
      );
      return parseStarter(makeVento(name));
    }
    case "servoBench": {
      const { makeServoBench } = await import(
        "../../commons-api/src/media/electronic-parts.ts"
      );
      return parseStarter(makeServoBench(name));
    }
    case "kestrel":
    case "swift": {
      const { makeKestrel, makeSwift } = await import(
        "../../commons-api/src/media/kestrel.ts"
      );
      const { electronicModel } = await import(
        "../../commons-api/src/media/electronic-parts.ts"
      );
      return parseStarter(
        electronicModel(
          start === "kestrel" ? makeKestrel(name) : makeSwift(name),
        ),
      );
    }
    case "stride": {
      const { makeStride } = await import(
        "../../commons-api/src/media/stride.ts"
      );
      return parseStarter(makeStride(name));
    }
    case "model":
    case "rover": {
      const { template } = await import(
        "../../commons-courses/lib/code-lab/model.ts"
      );
      return designSchema.parse({
        kind: "model",
        ...template(start === "rover" ? "rover" : "blank"),
        name,
      });
    }
    case "cad":
    case "plate":
      return designSchema.parse({
        kind: "cad",
        name,
        entities:
          start === "cad"
            ? []
            : [
                {
                  type: "rect",
                  x: 0,
                  y: 0,
                  width: 100,
                  height: 60,
                  layer: "Outline",
                },
                ...[
                  [8, 8],
                  [92, 8],
                  [8, 52],
                  [92, 52],
                ].map(([x, y]) => ({
                  type: "circle",
                  x,
                  y,
                  radius: 3,
                  layer: "Holes",
                  color: "#147761",
                })),
                {
                  type: "dimension",
                  x: 0,
                  y: 60,
                  x2: 100,
                  y2: 60,
                  offset: 9,
                  color: "#ac5317",
                  layer: "Dimensions",
                },
                {
                  type: "dimension",
                  x: 0,
                  y: 0,
                  x2: 0,
                  y2: 60,
                  offset: 9,
                  color: "#ac5317",
                  layer: "Dimensions",
                },
              ],
      });
    case "circuit":
      return designSchema.parse({
        kind: "circuit",
        name,
        board: "uno",
        components: [],
        wires: [],
      });
    case "striker": {
      const { makeStriker } = await import(
        "../../commons-api/src/media/striker.ts"
      );
      return designSchema.parse(makeStriker(name));
    }
    case "blink":
      return designSchema.parse({
        kind: "circuit",
        name,
        board: "pico",
        code: "from machine import Pin\nfrom time import sleep\n\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n    sleep(0.5)\n",
        components: [
          { kind: "resistor", x: 0.57, y: 0.38, ohms: 330 },
          { kind: "led", x: 0.78, y: 0.38 },
        ],
        wires: [
          { from: "GP15", to: "0.1", color: "green" },
          { from: "0.2", to: "1.A", color: "red" },
          { from: "1.K", to: "GND", color: "black" },
        ],
        model: {
          name: "Indicator",
          items: [
            {
              name: "Base",
              shape: "round",
              position: [0, 4, 0],
              size: [42, 8, 42],
              color: "#395069",
            },
            {
              name: "Lens",
              shape: "ball",
              position: [0, 9, 0],
              size: [16, 16, 16],
              color: "#fc4331",
              motion: {
                signal: "led",
                channel: 0,
                effect: "glow",
                axis: "y",
                reverse: false,
              },
            },
          ],
        },
      });
  }
}
