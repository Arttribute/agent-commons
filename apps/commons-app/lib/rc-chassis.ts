import type { ModelDesign } from "./designs.ts";
import type { Part } from "./electronics.ts";
import { radioBench } from "./electronic-catalog.ts";

// Exposed RC test chassis. Dimensions in mm, +Z forward. Demonstrate
// virtual traction and steering without assuming a gear ratio or torque.
export function rcChassis(name = "Ember RC chassis"): ModelDesign {
  const items: Part[] = [];
  type Vec = Part["position"];
  const orange = "#F65B28",
    navy = "#1B293D",
    rubber = "#242631",
    ivory = "#FFF2D2",
    alloy = "#A4B7CA",
    gold = "#FCC443";
  function mount(
    name: string,
    position: Vec,
    size: Vec,
    color: string,
    parent?: number,
    opts: Partial<Part> = {},
  ) {
    return items.push({
      name,
      position,
      size,
      color,
      shape: "round",
      rotation: [0, 0, 0],
      layer: "frame",
      parent,
      ...opts,
    });
  }
  const deck = mount("Main deck", [0, 20, 0], [98, 5, 246], navy, undefined, {
    bevel: 2,
  });
  for (const side of [-1, 1]) {
    const x = side * 47;
    mount("Side rail", [x, 7, 0], [4, 9, 128], orange, deck, { bevel: 1.5 });
    mount("Deck stripe", [x, 11.9, 0], [2, 0.8, 90], ivory, deck);
  }
  const [pack, speed, receiver, motor, servo] = radioBench.items;
  function device(p: Part, position: Vec, rotation: Vec = [0, 0, 0]) {
    items.push({ ...p, position, rotation, parent: deck, layer: "equipment" });
  }
  device(pack, [-21, 18.5, -3]);
  device(speed, [22, 9.5, -27]);
  device(receiver, [22, 8.5, 16]);
  device(motor, [0, 17.5, -70], [90, 0, 0]);
  device(servo, [0, 12, 69]);
  for (const z of [-27, 22]) {
    mount("Pack strap", [-21, 36, z], [40, 3, 7], orange, deck);
    for (const x of [-42, 0.5])
      mount("Strap foot", [x, 20, z], [2, 35, 7], orange, deck);
  }
  mount("Aerial socket", [31, 8, 44], [10, 11, 10], navy, deck);
  mount("Receiver aerial", [31, 45, 44], [2, 63, 2], rubber, deck, {
    shape: "cylinder",
  });
  mount("Aerial cap", [31, 78, 44], [4, 5, 4], gold, deck);
  for (const front of [true, false]) {
    const z = front ? 96 : -96;
    const prefix = front ? "Front" : "Rear";
    mount(
      prefix + " impact beam",
      [0, 10, front ? 128 : -128],
      [110, 15, 13],
      rubber,
      deck,
      { bevel: 5 },
    );
    mount(
      prefix + " protection strip",
      [0, 11, front ? 134 : -134],
      [84, 8, 3],
      orange,
      deck,
    );
    mount(prefix + " axle housing", [0, 9, z], [108, 13, 13], alloy, deck, {
      metal: 0.6,
    });
    mount(
      front ? "Steering rack" : "Final drive",
      [0, 16, z],
      [34, 23, 16],
      navy,
      deck,
      { bevel: 3 },
    );
    mount(
      front ? "Servo link" : "Motor coupler",
      [0, 17, front ? 81.75 : -85.75],
      [6, front ? 12.5 : 4.5, 6],
      alloy,
      deck,
      { shape: "cylinder", rotation: [90, 0, 0], metal: 0.6 },
    );
    for (const s of [-1, 1]) {
      const id = prefix + (s > 0 ? " left" : " right");
      mount(id + " bridge", [s * 59, 17, z], [20, 3, 9], alloy, deck, {
        metal: 0.65,
      });
      mount(id + " kingpin", [s * 65, 16, z], [4, 11, 4], gold, deck, {
        shape: "cylinder",
        metal: 0.6,
      });
      const carrier = mount(
        id + " stub",
        [s * 65, 9, z],
        [12, 12, 10],
        navy,
        deck,
        {
          hinge: front
            ? { id: 2, label: "Steering", axis: "y", limit: 22 }
            : undefined,
        },
      );
      mount(id + " spindle", [s * 6.5, 0, 0], [5, 5, 5], alloy, carrier, {
        shape: "cylinder",
        rotation: [0, 0, 90],
      });
      const wheel = mount(
        id + " tyre",
        [s * 20, 0, 0],
        [58, 26, 58],
        rubber,
        carrier,
        {
          shape: "cylinder",
          rotation: [0, 0, 90],
          layer: "equipment",
          motion: {
            signal: "motor",
            channel: 0,
            effect: "spin",
            axis: "y",
            reverse: true,
            drive: true,
          },
        },
      );
      const rim = (label: string, r: number, y: number, col: string) =>
        mount(id + label, [0, -s * y, 0], [r, 1.8, r], col, wheel, {
          shape: "cylinder",
          layer: "equipment",
        });
      rim(" bead", 42, 13, orange);
      rim(" rim", 34, 14, ivory);
      rim(" hub", 23, 15, navy);
      rim(" nut", 10, 16, alloy);
      for (let j = 0; j < 5; j++) {
        const a = (2 * Math.PI * j) / 5;
        mount(
          id + " bolt " + (j + 1),
          [8 * Math.cos(a), -s * 16, 8 * Math.sin(a)],
          [2.4, 1.6, 2.4],
          gold,
          wheel,
          { shape: "cylinder", layer: "equipment" },
        );
      }
    }
  }
  const hood = mount("Nose bridge", [0, 31, 103], [88, 6, 39], orange, deck, {
    bevel: 2.5,
    layer: "cover",
  });
  for (const x of [-36, 36]) {
    mount("Bridge post", [x, 22, 96], [5, 13, 5], navy, deck);
    mount("Front light", [x, -6, 17], [15, 6, 6], ivory, hood, {
      layer: "cover",
    });
    mount("Rear strut", [x, 21, -107], [4, 37, 7], alloy, deck);
    mount("Tail light", [x, 27, -114], [12, 6, 7], "#AD2538", deck, {
      layer: "cover",
    });
  }
  mount("Rear wing", [0, 42, -115], [104, 5, 28], orange, deck, {
    layer: "cover",
    bevel: 2,
  });
  for (const x of [-8, 8])
    mount("Nose stripe", [x, 3.3, 0], [9, 0.7, 37], ivory, hood, {
      layer: "cover",
    });
  return {
    kind: "model",
    version: 1,
    name,
    items,
    links: radioBench.links?.map((w) => ({ ...w })),
  };
}
