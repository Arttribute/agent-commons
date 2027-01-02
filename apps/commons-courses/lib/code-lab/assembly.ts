import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import {
  partDefinition,
  pivotOf,
  modelSchema,
  itemSchema,
  maxShapes,
  type ModelItem,
  type Model3D,
  type Triple,
} from "./model.ts";

const round = (n: number) => Math.round(n * 10000) / 10000;
const vector = (fn: (a: number) => number): Triple => [
  round(fn(0)),
  round(fn(1)),
  round(fn(2)),
];

// Both the preview and the editable assembly read the same shape data.
export function pieces(part: ModelItem): ModelItem[] {
  const definition = partDefinition(part.shape);
  if (!definition || part.opened) return [];
  const scale = vector((j) => part.size[j] / definition.size[j]);
  return definition.pieces.map((raw) => {
    const child = itemSchema.parse(raw);
    const across = child.shape === "cylinder" && child.rotation[2] === 90;
    return {
      ...child,
      position: vector((i) => child.position[i] * scale[i]),
      size: vector((i) =>
        Math.max(0.01, child.size[i] * scale[across ? [1, 0, 2][i] : i]),
      ),
      ...(child.bevel
        ? { bevel: round(child.bevel * Math.min(...scale)) }
        : {}),
      color: child.color === definition.color ? part.color : child.color,
    };
  });
}

export function deleteBranch(model: Model3D, index: number): Model3D {
  const removed = descendants(model, index);
  const kept = model.items.map((_, i) => i).filter((i) => !removed.has(i));
  return {
    ...model,
    items: kept.map((i) => {
      const p = model.items[i];
      return p.parent ? { ...p, parent: kept.indexOf(p.parent - 1) + 1 } : p;
    }),
  };
}

export function editableCopy(model: Model3D): Model3D {
  let result = model;
  for (let i = 0; i < model.items.length; i++) {
    const next = unpack(result, i);
    if (
      next !== result &&
      next.items.length <= maxShapes &&
      modelSchema.safeParse(next).success
    )
      result = next;
  }
  return result;
}

export function descendants(model: Model3D, index: number) {
  const ids = new Set([index]);
  for (let depth = 0; depth < 12; depth++) {
    const count = ids.size;
    model.items.forEach((item, i) => {
      if (item.parent && ids.has(item.parent - 1)) ids.add(i);
    });
    if (ids.size === count) break;
  }
  return ids;
}

export function unpack(model: Model3D, index: number): Model3D {
  const extras = pieces(model.items[index]);
  if (!extras.length) return model;
  const items = model.items.map((p, i) =>
    i === index ? { ...p, opened: true, pivot: pivotOf(p) } : p,
  );
  return {
    ...model,
    items: [...items, ...extras.map((p) => ({ ...p, parent: index + 1 }))],
  };
}

export function worldMatrix(model: Model3D, i: number): Matrix4 {
  const part = model.items[i];
  const matrix = new Matrix4().makeRotationFromEuler(
    new Euler(...(part.rotation.map(MathUtils.degToRad) as Triple)),
  );
  matrix.setPosition(...part.position);
  return part.parent
    ? worldMatrix(model, part.parent - 1).multiply(matrix)
    : matrix;
}
export const faces = {
  top: [1, 1],
  bottom: [1, -1],
  front: [2, 1],
  back: [2, -1],
  left: [0, -1],
  right: [0, 1],
} as const;
export type Face = keyof typeof faces;
export function fitPart(
  child: ModelItem,
  parent: ModelItem,
  face: Face,
): Triple {
  const [axis, sign] = faces[face];
  const offset: Triple = [0, 0, 0];
  offset[axis] = round((sign * (parent.size[axis] + child.size[axis])) / 2);
  return offset;
}

// Change mounting frames without moving the assembled part in its rest pose.
export function attach(
  model: Model3D,
  index: number,
  parent?: number,
  face?: Face,
): Model3D {
  const child = model.items[index];
  if (
    parent &&
    (!model.items[parent - 1] || descendants(model, index).has(parent - 1))
  )
    return model;
  let position: Triple, rotation: Triple;
  if (parent && face) {
    position = fitPart(child, model.items[parent - 1], face);
    rotation = [0, 0, 0];
  } else {
    const matrix = worldMatrix(model, index);
    if (parent) matrix.premultiply(worldMatrix(model, parent - 1).invert());
    const v = new Vector3(),
      q = new Quaternion();
    matrix.decompose(v, q, new Vector3());
    const e = new Euler().setFromQuaternion(q);
    position = vector((i) => v.getComponent(i));
    rotation = vector((i) => MathUtils.radToDeg([e.x, e.y, e.z][i]));
  }
  return {
    ...model,
    items: model.items.map((p, i) =>
      i === index ? { ...p, parent, position, rotation } : p,
    ),
  };
}

export function removeObject(model: Model3D, index: number): Model3D {
  // Children survive a deletion, reattached to the frame above it.
  const parent = model.items[index].parent;
  model.items.forEach((p, i) => {
    if (p.parent === index + 1) model = attach(model, i, parent);
  });
  const items = model.items
    .filter((_, i) => i !== index)
    .map((p) =>
      p.parent && p.parent > index + 1 ? { ...p, parent: p.parent - 1 } : p,
    );
  return { ...model, items };
}

export function copyObject(model: Model3D, index: number): Model3D {
  const branch = [...descendants(model, index)];
  const copies = branch.map((i) => {
    const { contacts: _terminals, ...p } = model.items[i];
    if (i !== index)
      return {
        ...p,
        parent: model.items.length + branch.indexOf(p.parent! - 1) + 1,
      };
    const [x, y, z] = p.position;
    return {
      ...p,
      name: p.name.slice(0, 39) + " copy",
      position: [x > 460 ? x - 12 : x + 12, y, z] as Triple,
    };
  });
  return { ...model, items: [...model.items, ...copies] };
}

// Apply a group resize to the editable pieces rather than losing the result
// when the drag handles are released. An ordinary attachment stays rigid.
export function editObject(
  model: Model3D,
  index: number,
  patch: Partial<ModelItem>,
): Model3D {
  const previous = model.items[index];
  const next = { ...previous, ...patch };
  if (patch.size && next.wallMm !== undefined) {
    // Keep a specified gauge through resizing. A shell cannot collapse or
    // silently become elliptical when a user pulls a single scale handle.
    const dome = next.shape === "dome";
    const width =
      next.size[0] !== previous.size[0]
        ? next.size[0]
        : next.size[2] !== previous.size[2]
          ? next.size[2]
          : dome
            ? 2 * next.size[1]
            : next.size[0];
    const diameter = Math.min(500, Math.max(2 * next.wallMm + 0.02, width));
    next.size = [diameter, dome ? diameter / 2 : next.size[1], diameter];
  }
  if (patch.size && previous.contacts && !patch.contacts)
    next.contacts = previous.contacts.map((c) => ({
      ...c,
      offset: vector((j) => (c.offset[j] * next.size[j]) / previous.size[j]),
    }));
  if (patch.size && previous.pivot && !patch.pivot)
    next.pivot = vector(
      (j) => (previous.pivot![j] * next.size[j]) / previous.size[j],
    );
  const items = model.items.map((p, i) => {
    if (i === index) return next;
    if (!previous.opened || p.parent !== index + 1) return p;
    const ratio = vector((j) => next.size[j] / previous.size[j]);
    const position = vector((j) => p.position[j] * ratio[j]);
    const cylinder = p.shape === "cylinder" && p.rotation[2] === 90;
    const size = vector((j) => p.size[j] * ratio[cylinder ? [1, 0, 2][j] : j]);
    return {
      ...p,
      size,
      position,
      color: p.color === previous.color ? next.color : p.color,
    };
  });
  return { ...model, items };
}

export function insertModel(model: Model3D, extra: Model3D): Model3D {
  const offset = model.items.length;
  const added = extra.items.map((p) =>
    p.parent ? { ...p, parent: p.parent + offset } : p,
  );
  return { ...model, items: [...model.items, ...added] };
}

export function extractPart(model: Model3D, index: number): Model3D {
  const ids = [...descendants(model, index)];
  return {
    name: model.items[index].name,
    items: ids.map((i, j) => {
      const part = model.items[i];
      if (!j)
        return {
          ...part,
          parent: undefined,
          position: [0, part.size[1] / 2, 0] as Triple,
        };
      return { ...part, parent: ids.indexOf(part.parent! - 1) + 1 };
    }),
  };
}
