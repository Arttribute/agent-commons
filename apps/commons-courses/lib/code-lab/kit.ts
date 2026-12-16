import { boards, partName, type Project } from "./project.ts";
import { languageInfo, languageOf, choices } from "./languages.ts";
import { notebookFile } from "./notebook.ts";
import { terminalName, wireColor, withWiring } from "./wiring.ts";
import { artifactDocument } from "./artifacts.ts";
import { surfaceLabels } from "./studio-schema.ts";

function quote(v: unknown) {
  const s = String(v ?? "");
  return (
    '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
  );
}
const csv = (rows: unknown[][]) =>
  rows.map((row) => row.map(quote).join(",")).join("\r\n");
const json = (v: unknown) => JSON.stringify(v, null, 2);
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function time(seconds: number) {
  const t = Math.round(seconds * 1000);
  return (
    [
      Math.floor(t / 3600000),
      Math.floor(t / 60000) % 60,
      Math.floor(t / 1000) % 60,
    ]
      .map((n) => String(n).padStart(2, "0"))
      .join(":") +
    "." +
    String(t % 1000).padStart(3, "0")
  );
}
export function projectFiles(p: Project) {
  const files: Record<string, string> = { "commonlab-project.json": json(p) };
  const device = p.device ?? (boards[p.board].pins.length ? p : undefined);
  const instructions = [
    "# CommonLab project",
    "Extract this folder and open index.html in a browser. Inspect any included source before running it. Use Import project in the original CommonLab template to continue editing commonlab-project.json.",
    "This package includes project code, shared annotations and selected files. Check their contents before distribution.",
  ];
  function program(board: Project, prefix: string) {
    if (board.board === "notebook") {
      files[prefix + "model.ipynb"] = notebookFile(board.code);
      return;
    }
    if (!choices(board.board).length) return;
    const lang = languageOf(board);
    files[
      prefix + (lang === "cpp" ? "sketch/sketch.ino" : languageInfo[lang].file)
    ] = board.code;
    for (const l of choices(board.board)) {
      const draft = board.programs?.[l];
      if (draft)
        files[prefix + "alternates/" + languageInfo[l].file] = draft.code;
    }
  }
  if (!boards[p.board].pins.length) program(p, "code/");
  if (device) {
    const circuit = withWiring(device);
    program(circuit, "firmware/");
    const components = circuit.components;
    files["circuit/parts.csv"] = csv([
      ["Reference", "Component", "Simulation value", "Pins"],
      ...components.map((c, i) => [
        i + 1,
        partName(c),
        c.value,
        c.pins.join(" "),
      ]),
    ]);
    files["circuit/connections.csv"] = csv([
      ["From", "To", "From terminal", "To terminal", "Color"],
      ...circuit.wires.map((w) => [
        terminalName(w.from, components),
        terminalName(w.to, components),
        w.from,
        w.to,
        wireColor(w),
      ]),
    ]);
    files["circuit/netlist.json"] = json({
      board: circuit.board,
      components,
      wires: circuit.wires,
      customParts: circuit.library,
    });
    instructions.push(
      "The " +
        boards[device.board].name +
        " folder includes a parts list, point-to-point connections, a CommonLab JSON netlist and " +
        languageInfo[languageOf(device)].name +
        " source. Check board support, pin assignments, power, drivers and component ratings before use. Simulator-only languages and APIs may need porting. This is not a PCB fabrication file.",
    );
  }
  if (p.model?.items.length) {
    files["model/assembly.json"] = json(p.model);
    instructions.push(
      "GLB uses meters and Y up. Binary STL uses millimeters and Z up. Separate STL files use the local part axes. The assembly is in its rest pose. Check scale, joints, clearances, separate shells, manifold geometry, wall thickness, orientation and supports in a slicer before printing.",
    );
  }
  const shots = p.studio?.video?.shots;
  if (shots) {
    let elapsed = 0;
    files["story/sequence.json"] = json(shots);
    files["story/captions.vtt"] =
      "WEBVTT\n\n" +
      shots
        .map((shot, i) => {
          const start = elapsed;
          elapsed += shot.seconds;
          return shot.caption
            ? i +
                1 +
                "\n" +
                time(start) +
                " --> " +
                time(elapsed) +
                "\n" +
                escape(shot.caption.replace(/\s+/g, " ")) +
                "\n\n"
            : "";
        })
        .join("");
    instructions.push(
      "Video shots keep their captions and durations. Local clips require relinking. Attach the rendered film to include playback in the demo.",
    );
  }
  for (const kind of ["audio", "music", "video", "image"] as const) {
    const asset = p.studio?.[kind];
    if (asset) files["story/" + kind + ".txt"] = asset.prompt;
  }
  files["README.md"] = instructions.join("\n\n");
  return files;
}
export function portableDemo(
  p: Project,
  title: string,
  art: string,
  attachments: { kind: string; path: string }[],
) {
  const files = projectFiles(p);
  let links = "";
  for (const key of ["game", "web"] as const) {
    const item = p.studio?.[key];
    if (!item) continue;
    files[key + "/index.html"] = artifactDocument(
      item.source,
      item.title,
      art,
      p.model,
    );
    links +=
      '<button data-src="' +
      key +
      '/index.html">Open ' +
      surfaceLabels[key] +
      "</button>";
  }
  const media = attachments
    .map(({ kind, path }) =>
      kind === "audio"
        ? '<audio src="' + path + '" controls></audio>'
        : kind === "video"
          ? '<video controls src="' + path + '"></video>'
          : '<img alt="Project artwork" src="' + path + '">',
    )
    .join("");
  const story =
    p.studio?.video?.shots
      .map(
        (s) =>
          "<li><strong>" +
          s.seconds +
          "s</strong> " +
          escape(s.caption) +
          "</li>",
      )
      .join("") ?? "";
  const source = p.device?.code ?? p.code;
  const useful = Object.keys(files)
    .filter((path) => !path.endsWith(".html"))
    .map((path) => '<a href="' + path + '" download>' + path + "</a>")
    .join("");
  // All user strings are escaped. Interactive artifacts start only on demand,
  // inside an opaque-origin sandbox just like the editor.
  const page = `<style>
 body{background:#f7f8f5;color:#163335;font:16px/1.6 system-ui;margin:0 auto;padding:4vw;max-width:1050px}
 h1{font-size:clamp(30px,6vw,68px);line-height:1.05;margin:.4em 0}
 a,button{display:inline-block;padding:8px 14px;margin:4px;border-radius:16px;border:none;background:#e1f2eb;color:inherit;font:inherit;cursor:pointer}
 button{color:white;background:#126c61}canvas,img,video,audio,iframe{box-sizing:border-box;display:block;width:100%;max-height:70vh;object-fit:contain;background:white;border:0;border-radius:20px;margin:20px 0}
 canvas{touch-action:none}pre{overflow:auto;padding:1.5em;background:#102535;color:white;border-radius:18px}iframe{height:600px}[hidden]{display:none}
 </style><strong>CommonLab · Project demo</strong><h1>${escape(title)}</h1>
 ${p.model?.items.length || art ? '<canvas width="1000" height="520" aria-label="Artwork"></canvas>' : ""}
 ${links}<button id="stop" hidden>Stop</button><iframe hidden title="Interactive preview" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>
 ${media}${story ? "<h2>Storyboard</h2><ol>" + story + "</ol>" : ""}
 ${source ? "<details><summary>Source</summary><pre>" + escape(source) + "</pre></details>" : ""}
 <h2>Project files</h2>${useful}
 <script>
 const c=document.querySelector("canvas"),frame=document.querySelector("iframe"),stopButton=document.getElementById("stop");
 if(c){
 const ctx=c.getContext("2d");let angle=.24;
 function draw(){ctx.clearRect(0,0,c.width,c.height);lab.draw(ctx,500,260,425,angle)}
 c.onpointermove=e=>{const b=c.getBoundingClientRect();angle=6.28*(e.clientX-b.x)/b.width;draw()};draw();addEventListener("load",draw);setTimeout(draw,450);
 }
 document.querySelectorAll("[data-src]").forEach(b=>b.onclick=()=>{frame.src=b.dataset.src;stopButton.hidden=frame.hidden=false;frame.scrollIntoView()});
 stopButton.onclick=()=>{frame.src="about:blank";frame.hidden=stopButton.hidden=true};
 </script>`;
  files["index.html"] = artifactDocument(page, title, art, p.model)
    .replace("frame-src 'none'", "frame-src 'self' file:")
    .replace("media-src data: blob:", "media-src data: blob: 'self' file:")
    .replace("img-src data: blob:", "img-src data: blob: 'self' file:");
  return files;
}
