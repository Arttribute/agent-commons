import type { ModelDesign } from "./designs.ts";
import type { Part } from "./electronics.ts";
import { subsetModel } from "./module-library.ts";
import {
  makeServoBench,
  radioParts,
  piCamera,
  busBench,
  radioBench,
  benchParts,
} from "../../commons-api/src/media/electronic-parts.ts";

const { pi, camera, imu, usb, adapter, servo, dc } = benchParts;
const bench = makeServoBench();
const radio = radioParts();
function entry(group: string, model: ModelDesign) {
  const terms = model.items.flatMap((p) => [
    p.name,
    p.device?.part,
    p.device?.kind,
    ...(p.contacts?.map((c) => c.pin) ?? []),
  ]);
  return {
    group,
    model,
    keywords: [group, model.name, ...terms].join(" ").toLowerCase(),
  };
}
function singles(group: string, parts: Part[]) {
  return parts.map((p) =>
    entry(group, subsetModel({ ...bench, items: [p], links: [] }, [0], p.name)),
  );
}
export const catalog = [
  ...[bench, piCamera, busBench, radioBench].map((m) => entry("Kits", m)),
  ...singles("Boards", [bench.items[0], bench.items[1], pi, adapter]),
  ...singles("Sensors", [camera, imu]),
  ...singles("Motors", [bench.items[4], servo, radio[5], radio[6]]),
  ...singles("Power", [bench.items[2], bench.items[3], usb, dc, radio[0]]),
  ...singles("RC", [radio[1], radio[2], radio[3], radio[4]]),
];
