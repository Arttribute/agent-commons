import { zipSync, strToU8 } from "fflate";
import type {
  Placement,
  Solid,
} from "../../commons-courses/components/code-lab/model-print";
const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replace(/[\x00-\x1f]/g, " ");
export function threeMF(rows: Placement[], title: string, colors = true) {
  const materials: string[] = [],
    objects: string[] = [],
    parts: string[] = [];
  let id = 2;
  for (const { x, y, piece } of rows) {
    const ids: number[] = [];
    for (const s of piece.solids) {
      const name = esc(piece.part.name);
      let color = materials.indexOf(s.color);
      if (color === -1) {
        color = materials.length;
        materials.push(s.color);
      }
      const index = id++;
      ids.push(index);
      const vertices = s.vertices
        .map(([a, b, c]) => `<vertex x="${a}" y="${b}" z="${c}"/>`)
        .join("");
      const triangles = s.triangles
        .map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`)
        .join("");
      objects.push(
        `<object id="${index}" name="${name}" type="model" ${colors ? 'pid="1" pindex="' + color + '"' : ""}><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object>`,
      );
    }
    if (!ids.length) continue;
    let object = ids[0];
    if (ids.length > 1) {
      object = id++;
      objects.push(
        `<object id="${object}" name="${esc(piece.part.name)}" type="model"><components>${ids.map((i) => '<component objectid="' + i + '"/>').join("")}</components></object>`,
      );
    }
    parts.push(
      `<item objectid="${object}" transform="1 0 0 0 1 0 0 0 1 ${x.toFixed(3)} ${y.toFixed(3)} 0"/>`,
    );
  }
  if (!parts.length) throw Error("Choose at least one solid.");
  const mat = colors
    ? '<basematerials id="1">' +
      materials
        .map(
          (c, i) =>
            `<base name="Finish ${i + 1}" displaycolor="${c.toUpperCase()}"/>`,
        )
        .join("") +
      "</basematerials>"
    : "";
  const xml = '<?xml version="1.0" encoding="UTF-8"?>';
  return zipSync(
    {
      "[Content_Types].xml": strToU8(
        xml +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(
        xml +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      "3D/3dmodel.model": strToU8(
        xml +
          `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><resources>${mat}${objects.join("")}</resources><build>${parts.join("")}</build></model>`,
      ),
    },
    { level: 4 },
  );
}

// AP214 with planar, trimmed faces and shared edges. A faceted solid retains
// scale and part names without claiming a feature tree or exact curves.
export function facetedStep(solids: Solid[], title: string) {
  const lines: string[] = [];
  const rec = (content: string) => {
    const id = "#" + (lines.length + 1);
    lines.push(id + "=" + content + ";");
    return id;
  };
  const text = (s: string) =>
    "'" +
    s
      .replace(/[^ -~]/g, " ")
      .replaceAll("'", "''")
      .replaceAll("\\", "/") +
    "'";
  const name = text(title);
  const application = rec("APPLICATION_CONTEXT('automotive design')");
  rec(
    `APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${application})`,
  );
  const prod = rec(`PRODUCT_CONTEXT('',${application},'mechanical')`);
  const product = rec(`PRODUCT(${name},${name},'',(${prod}))`);
  const f = rec(`PRODUCT_DEFINITION_FORMATION('1','',${product})`);
  const c = rec(
    `PRODUCT_DEFINITION_CONTEXT('part definition',${application},'design')`,
  );
  const p = rec(`PRODUCT_DEFINITION('design','',${f},${c})`);
  const ps = rec(`PRODUCT_DEFINITION_SHAPE('','',${p})`);
  const mm = rec("(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))");
  const rad = rec("(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))");
  const sr = rec("(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())");
  const eps = rec(
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-6),${mm},'distance_accuracy_value','')`,
  );
  const context = rec(
    `(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${eps})) GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr})) REPRESENTATION_CONTEXT('Model','3D'))`,
  );
  const origin = rec("CARTESIAN_POINT('',(0.,0.,0.))");
  const basis = rec(`AXIS2_PLACEMENT_3D('',${origin},$,$)`);
  const bodies = solids.map((s) => {
    const vertices = s.vertices.map((v) =>
      rec(`CARTESIAN_POINT('',(${v.map((a) => a.toFixed(5)).join(",")}))`),
    );
    const points = vertices.map((v) => rec(`VERTEX_POINT('',${v})`));
    const edges = new Map<string, { id: string; uses: number }>();
    const delta = (a: number, b: number) =>
      s.vertices[b].map((v, i) => v - s.vertices[a][i]);
    function unit(d: number[]) {
      const n = Math.hypot(...d);
      if (!n) throw Error("This part has collapsed edges.");
      return rec(
        `DIRECTION('',(${d.map((v) => (v / n).toFixed(10)).join(",")}))`,
      );
    }
    function edge(a: number, b: number) {
      const i = Math.min(a, b),
        j = Math.max(a, b),
        key = i + "-" + j;
      let e = edges.get(key);
      if (!e) {
        const v = rec(`VECTOR('',${unit(delta(i, j))},1.)`);
        const line = rec(`LINE('',${vertices[i]},${v})`);
        e = {
          id: rec(`EDGE_CURVE('',${points[i]},${points[j]},${line},.T.)`),
          uses: 0,
        };
        edges.set(key, e);
      }
      e.uses++;
      return rec(`ORIENTED_EDGE('',*,*,${e.id},${a === i ? ".T." : ".F."})`);
    }
    const faces = s.triangles.map(([a, b, c]) => {
      const l = rec(
        `EDGE_LOOP('',(${edge(a, b)},${edge(b, c)},${edge(c, a)}))`,
      );
      const boundary = rec(`FACE_OUTER_BOUND('',${l},.T.)`);
      const u = delta(a, b),
        v = delta(a, c);
      const normal = unit([
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ]);
      const cs = rec(
        `AXIS2_PLACEMENT_3D('',${vertices[a]},${normal},${unit(u)})`,
      );
      const plane = rec(`PLANE('',${cs})`);
      return rec(`ADVANCED_FACE('',(${boundary}),${plane},.T.)`);
    });
    if (Array.from(edges.values()).some((e) => e.uses !== 2))
      throw Error("This part needs a closed mesh for STEP.");
    const shell = rec(`CLOSED_SHELL('',(${faces.join(",")}))`);
    return rec(`MANIFOLD_SOLID_BREP(${text(s.name)},${shell})`);
  });
  const rep = rec(
    `ADVANCED_BREP_SHAPE_REPRESENTATION(${name},(${[basis, ...bodies].join(",")}),${context})`,
  );
  rec(`SHAPE_DEFINITION_REPRESENTATION(${ps},${rep})`);
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('Faceted model in mm'),'2;1');
FILE_NAME(${name},'${new Date().toISOString().slice(0, 19)}',('Agent Commons'),('Agent Commons'),'Studio','Studio','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
${lines.join("\n")}
ENDSEC;
END-ISO-10303-21;
`;
}
