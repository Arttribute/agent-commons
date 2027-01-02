import * as T from "three";

export type CutAxis = "x" | "y" | "z";
const axes = { x: ["y", "z"], y: ["z", "x"], z: ["x", "y"] } as const;
type Edge = [number, number, number, number];
const tolerance = 1e-7;
const along = ([a, b, c, d]: Edge, u: number) =>
  b + ((d - b) * (u - a)) / (c - a);

// Use the actual, posed manufacturing mesh. Close the cut with an even-odd
// scan across each band between consecutive vertices. Nested loops subtract
// holes, including through-bores and disconnected islands in the same part.
export function sectionMesh(mesh: T.Mesh, axis: CutAxis, offset: number) {
  const [u, v] = axes[axis];
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const box = geo.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
  if (
    box.min[axis] >= offset - tolerance ||
    box.max[axis] <= offset + tolerance
  )
    return;
  const pos = geo.getAttribute("position"),
    idx = geo.index;
  const vertices = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  const lines: Edge[] = [];
  const levels = new Set<number>();
  for (let i = 0; i < (idx?.count ?? pos.count); i += 3) {
    for (let j = 0; j < 3; j++) {
      const p = vertices[j]
        .fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j)
        .applyMatrix4(mesh.matrixWorld);
      if (Math.abs(p[axis] - offset) < tolerance) p[axis] = offset;
    }
    // Half-open classification counts an on-plane edge from only one side.
    let first = true,
      a = 0,
      b = 0;
    for (let j = 0; j < 3; j++) {
      const p = vertices[j],
        q = vertices[(j + 1) % 3];
      if (p[axis] < offset === q[axis] < offset) continue;
      const t = (offset - p[axis]) / (q[axis] - p[axis]);
      const c = p[u] + t * (q[u] - p[u]),
        d = p[v] + t * (q[v] - p[v]);
      if (first) {
        a = c;
        b = d;
        first = false;
        continue;
      }
      if (Math.abs(a - c) > tolerance || Math.abs(b - d) > tolerance) {
        lines.push([a, b, c, d]);
        levels.add(a);
        levels.add(c);
      }
    }
  }
  if (!lines.length) return;
  const rows = [...levels].sort((a, b) => a - b);
  const faces: number[] = [];
  const put = (a: number, b: number) => {
    if (axis === "x") faces.push(offset, a, b);
    else if (axis === "y") faces.push(b, offset, a);
    else faces.push(a, b, offset);
  };
  let area = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      c = rows[i],
      mid = (a + c) / 2;
    if (c - a < tolerance) continue;
    const edges = lines
      .filter((l) => l[0] < mid !== l[2] < mid)
      .sort((l, r) => along(l, mid) - along(r, mid));
    // An open section has no defensible interior. Do not invent material.
    if (edges.length % 2) return;
    for (let j = 0; j < edges.length; j += 2) {
      const low = edges[j],
        high = edges[j + 1];
      const b = along(low, a),
        d = along(low, c),
        f = along(high, a),
        g = along(high, c);
      if (g - d > tolerance) {
        put(a, b);
        put(c, d);
        put(c, g);
        area += ((g - d) * (c - a)) / 2;
      }
      if (f - b > tolerance) {
        put(a, b);
        put(c, g);
        put(a, f);
        area += ((f - b) * (c - a)) / 2;
      }
    }
  }
  if (!faces.length) return;
  return { faces, area, lines, axis };
}
type Cut = NonNullable<ReturnType<typeof sectionMesh>>;

// Chords at the chosen point, stopping at the first void on each side.
// These are directional spans, not a guarantee of minimum wall thickness.
export function probeCut(cut: Cut, point: T.Vector3) {
  const [u, v] = axes[cut.axis];
  function span(cross: boolean) {
    const loc = point[cross ? v : u],
      station = point[cross ? u : v];
    const values: number[] = [];
    for (const [a, b, c, d] of cut.lines) {
      const e: Edge = cross ? [b, a, d, c] : [a, b, c, d];
      if (e[0] <= loc !== e[2] <= loc) values.push(along(e, loc));
    }
    values.sort((a, b) => a - b);
    for (let i = 0; i + 1 < values.length; i += 2)
      if (
        values[i] <= station + tolerance &&
        values[i + 1] >= station - tolerance
      )
        return values[i + 1] - values[i];
  }
  return { [u]: span(true), [v]: span(false) };
}

// A separate, disposable overlay keeps inspection out of the saved model
// and all exports. Recompute only the meshes which change relative to the cut.
export function sectionOverlay() {
  const group = new T.Group();
  const cache = new Map<
    T.Mesh,
    { matrix: T.Matrix4; cap?: T.Mesh<T.BufferGeometry, T.ShaderMaterial> }
  >();
  let plane: CutAxis | undefined,
    coordinate = NaN;
  function release(mesh: T.Mesh) {
    const cap = cache.get(mesh)?.cap;
    if (cap) {
      cap.removeFromParent();
      cap.geometry.dispose();
      cap.material.dispose();
    }
    cache.delete(mesh);
  }
  function clear() {
    for (const mesh of cache.keys()) release(mesh);
  }
  function update(
    model: T.Group,
    axis: CutAxis,
    offset: number,
    pitch: number,
  ) {
    if (plane !== axis || coordinate !== offset) {
      clear();
      plane = axis;
      coordinate = offset;
    }
    model.updateMatrixWorld(true);
    const seen = new Set<T.Mesh>();
    function visit(obj: T.Object3D, part: number) {
      if (!obj.visible) return;
      const id = obj.userData.partIndex ?? part;
      if (obj instanceof T.Mesh) {
        seen.add(obj);
        const prev = cache.get(obj);
        if (
          prev?.matrix.equals(obj.matrixWorld) &&
          (!prev.cap || prev.cap.userData.partIndex === id)
        )
          return;
        release(obj);
        const matrix = obj.matrixWorld.clone();
        const data = sectionMesh(obj, axis, offset);
        if (!data) {
          cache.set(obj, { matrix });
          return;
        }
        const geometry = new T.BufferGeometry();
        geometry.setAttribute(
          "position",
          new T.Float32BufferAttribute(data.faces, 3),
        );
        // A custom shader excludes global clipping on the plane itself. Use
        // object colours and opposite hatch angles on neighbouring parts.
        const mat = new T.ShaderMaterial({
          uniforms: {
            tint: { value: obj.material.color },
            pitch: { value: pitch },
            signU: { value: id % 2 ? 1 : -1 },
          },
          side: T.DoubleSide,
          vertexShader: `varying vec2 uvCut;
         void main(){uvCut=position.${axes[axis].join("")};gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0);}`,
          fragmentShader: `varying vec2 uvCut;
         uniform vec3 tint;
         uniform float pitch;
         uniform float signU;
         void main(){
           float phase=(uvCut.x+signU*uvCut.y)/pitch;
           float width=max(fwidth(phase),.001);
           float hatch=(1.0-smoothstep(.035,.035+width,abs(fract(phase)-.5)))*(1.-smoothstep(.16,.48,width));
           vec3 ink=mix(vec3(.98),vec3(.08),step(.36,dot(tint,vec3(.2126,.7152,.0722))));
           gl_FragColor=vec4(mix(tint,ink,.07+hatch*.38),1.);
           #include <colorspace_fragment>
         }`,
        });
        const cap = new T.Mesh(geometry, mat);
        cap.userData = { partIndex: id, cut: data };
        group.add(cap);
        cache.set(obj, { matrix, cap });
      } else obj.children.forEach((c) => visit(c, id));
    }
    visit(model, -1);
    for (const mesh of cache.keys()) if (!seen.has(mesh)) release(mesh);
  }
  return { group, update, clear };
}
