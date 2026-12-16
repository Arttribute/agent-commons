import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Gamepad2,
  Library,
  Play,
  Square,
  ArrowUpRight,
  Code2,
} from "lucide-react";
import type { Project, Room } from "@/lib/code-lab/project";
import { cloudEnabled } from "@/lib/code-lab/cloud";
import { artifactDocument } from "@/lib/code-lab/artifacts";
import { frontSketch } from "@/lib/code-lab/sketch-design";
import {
  type Studio,
  studioSchema,
  surfaceLabels,
} from "@/lib/code-lab/studio-schema";
import { sketchImage, sketchFile } from "./sketch-art";
import { cloud, LibraryLink, MediaTools, upload } from "./creative-cloud";
import { Storyboard } from "./storyboard";
import { downloadBlob } from "./creative-cloud";

type Kind = "game" | "web" | "image" | "video" | "audio" | "music";

// A port scoped to this sandbox returns only its visible canvas, text and
// dimensions. No credentials, project files or commands cross this bridge.
const observer = `<script>
addEventListener("message",function(e){
 if(e.source!==parent||e.data!=="lab-frame"||!e.ports.length)return;
 const canvas=document.querySelector("canvas");
 const result={text:(document.body.innerText||"").slice(0,900),viewport:innerWidth+"×"+innerHeight};
 try{
  if(canvas&&canvas.width&&canvas.height){
   const b=canvas.getBoundingClientRect(),scale=Math.min(1,960/Math.max(canvas.width,canvas.height));
   const c=document.createElement("canvas");c.width=canvas.width*scale;c.height=canvas.height*scale;
   const ctx=c.getContext("2d");ctx.fillStyle="#e4ecf0";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(canvas,0,0,c.width,c.height);
   result.frame=c.toDataURL("image/jpeg",.8);
   result.viewport+=" · canvas "+[b.x,b.y,b.width,b.height].map(Math.round).join(",");
  }
 }catch{}
 e.ports[0].postMessage(result);
});
</script>`;
export function StudioArtifact({
  root,
  kind,
  room,
  paused,
  update,
  ask,
  approved,
  consume,
  addFile,
}: {
  addFile: (file: File) => void;
  approved: boolean;
  consume: () => void;
  root: Project;
  kind: Kind;
  room?: Room;
  paused: boolean;
  update: (s: Studio, record?: boolean) => void;
  ask?: (s: string) => void;
}) {
  const studio = root.studio!;
  const content = studio[kind]!;
  const [preview, setPreview] = useState<{
    doc: string;
    version: typeof content;
  }>();
  const [issue, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState("");
  const [project, setProject] = useState("");
  const [refMode, selectRef] = useState(
    root.model?.items.length ? "model" : "sketch",
  );
  const [editing, setEditing] = useState(false);
  const drawing = useMemo(() => {
    if (refMode === "model" && root.model?.items.length) {
      try {
        return frontSketch(root.model);
      } catch {
        return root.sketch;
      }
    }
    return root.sketch;
  }, [root.sketch, root.model, refMode]);
  const enabled = !room || room.manages || cloudEnabled(room.settings);
  const sound = kind === "audio" || kind === "music";
  const media = kind === "image" || kind === "video" || sound;
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (speech.current) window.speechSynthesis?.cancel();
    },
    [],
  );
  const current = preview?.version === content && !paused ? preview.doc : "";
  const last = useRef({ field: "", stamp: 0 });
  useEffect(() => {
    if (paused) {
      const timer = setTimeout(() => setPreview(undefined), 0);
      return () => clearTimeout(timer);
    }
  }, [paused]);
  function patch(changes: Record<string, unknown>, field = "") {
    const next = { ...studio, [kind]: { ...content, ...changes } };
    if (!studioSchema.safeParse(next).success) {
      warn("Check your title, shot count and project size.");
      return;
    }
    const stamp = Date.now();
    const record =
      !field ||
      last.current.field !== field ||
      stamp - last.current.stamp > 650;
    last.current = { field, stamp };
    warn("");
    update(next, record);
  }
  async function documentSource(small = false) {
    if (!("source" in content)) throw Error("Open a game or web page first.");
    let size = small ? 320 : 720;
    while (true) {
      const art = root.sketch?.length
        ? await sketchImage(root.sketch, size, true)
        : "";
      const doc = artifactDocument(
        content.source,
        content.title,
        art,
        refMode === "model" ? root.model : undefined,
      );
      if (!small || doc.length < 108000 || size <= 100) return doc;
      size = Math.floor(size * 0.62);
    }
  }
  async function perform(
    action: "preview" | "download" | "arcade" | "library",
  ) {
    if (paused || busy) return;
    setBusy(true);
    warn("");
    try {
      if (
        action === "arcade" &&
        !confirm(
          "Copy this game, artwork and model into a new private Arcade draft?",
        )
      )
        return;
      const html = media ? "" : await documentSource(action === "arcade");
      if (action === "preview") {
        setPreview({
          doc: html.replace("<script>", () => observer + "<script>"),
          version: content,
        });
        return;
      }
      if (action === "arcade") {
        const { projectId, incomplete } = await cloud<{
          projectId: string;
          incomplete?: boolean;
        }>(room?.id, { op: "arcade", source: html, title: content.title });
        setProject(projectId);
        if (incomplete)
          warn(
            "Arcade created the draft but could not import the game. Download the HTML to keep your changes.",
          );
        return;
      }
      if (media && !drawing?.length)
        throw Error("Add artwork in Sketch first.");
      const blob = media
        ? await sketchFile(drawing!, "png", 1200)
        : new Blob([html], { type: "text/html" });
      const format = media ? "png" : "html";
      if (action === "download")
        downloadBlob(blob, content.title + "." + format);
      else
        setItem((await upload(room?.id, blob, content.title, format)).itemId);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // One approved action, tied to this exact in-memory project. Opening a
  // saved file, switching tabs or reloading can never start its scripts.
  const performApproved = useRef(() => {});
  useEffect(() => {
    performApproved.current = () => {
      consume();
      void perform("preview");
    };
  });
  useEffect(() => {
    if (!approved || paused) return;
    const timer = setTimeout(() => performApproved.current(), 0);
    return () => clearTimeout(timer);
  }, [approved, paused]);
  async function references() {
    const draws =
      kind === "video"
        ? studio.video!.shots.map((s) =>
            s.clip ? undefined : (s.sketch ?? drawing),
          )
        : [drawing];
    const seen = new Set<string>();
    const files: Blob[] = [];
    for (const shapes of draws) {
      if (!shapes?.length) continue;
      const key = JSON.stringify(shapes);
      if (seen.has(key)) continue;
      seen.add(key);
      files.push(await sketchFile(shapes, "png", 960));
    }
    return files;
  }
  const prompt = "prompt" in content ? content.prompt : "";
  const sequence =
    kind === "video"
      ? studio
          .video!.shots.map(
            (s, i) => "Shot " + (i + 1) + " (" + s.seconds + " s) " + s.caption,
          )
          .join("\n")
      : "";
  return (
    <div
      data-lab-artifact={
        surfaceLabels[kind] + (current ? " preview" : media ? "" : " source")
      }
      className="flex min-h-0 w-full min-w-0 flex-col bg-stone-50"
    >
      <fieldset
        disabled={paused || busy}
        className="flex shrink-0 flex-wrap items-center gap-1 border-b border-stone-200 bg-white px-3 py-2"
      >
        {editing ? (
          <input
            autoFocus
            aria-label="Project title"
            className="max-w-40 rounded border p-1"
            maxLength={80}
            defaultValue={content.title}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              if (e.target.value.trim())
                patch({ title: e.target.value.trim() });
              setEditing(false);
            }}
          />
        ) : (
          <button
            title="Rename"
            className="mr-auto max-w-48 truncate px-1 font-medium"
            onClick={() => setEditing(true)}
          >
            {content.title}
          </button>
        )}
        {root.model?.items.length && !!root.sketch?.length && (
          <select
            aria-label="Artwork source"
            className="rounded border p-1 text-xs"
            value={refMode}
            onChange={(e) => {
              setPreview(undefined);
              selectRef(e.target.value);
            }}
          >
            <option value="model">3D model</option>
            <option value="sketch">Sketch</option>
          </select>
        )}
        {!media &&
          (current ? (
            <button
              className="studio-btn bg-stone-100"
              onClick={() => setPreview(undefined)}
            >
              <Square size={12} />
              Stop & edit
            </button>
          ) : (
            <button
              className="studio-btn bg-[#b8f56d]"
              onClick={() => perform("preview")}
            >
              <Play size={13} />
              {kind === "game" ? "Play" : "Preview"}
            </button>
          ))}
        {!sound && kind !== "video" && (
          <button className="studio-btn" onClick={() => perform("download")}>
            <Download size={14} />
            {media ? "PNG" : "HTML"}
          </button>
        )}
        {!sound && enabled && kind !== "video" && (
          <button className="studio-btn" onClick={() => perform("library")}>
            <Library size={14} />
            Save to Library
          </button>
        )}
        {enabled && kind === "game" && (
          <button className="studio-btn" onClick={() => perform("arcade")}>
            <Gamepad2 size={15} />
            Copy to Arcade
          </button>
        )}
        {item && <LibraryLink itemId={item} />}
        {project && (
          <a
            target="_blank"
            rel="noopener noreferrer"
            className="studio-btn bg-teal-50"
            href={
              "https://arcade.agentcommons.io/studio/" +
              encodeURIComponent(project)
            }
          >
            Open Arcade draft
            <ArrowUpRight size={14} />
          </a>
        )}
      </fieldset>
      {issue && (
        <p role="alert" className="bg-amber-50 p-2 text-xs">
          {issue}
        </p>
      )}
      {"source" in content ? (
        current ? (
          <iframe
            data-play
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            allow="camera 'none'; microphone 'none'; display-capture 'none'; clipboard-read 'none'; clipboard-write 'none'"
            className="min-h-0 w-full flex-1 bg-white"
            title={surfaceLabels[kind] + " preview"}
            srcDoc={current}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 bg-[#172632] px-4 py-2 text-xs text-stone-200">
              <Code2 size={14} /> Source · index.html{" "}
              <span className="ml-auto">
                {root.model?.items.length && refMode === "model"
                  ? root.model.items.length + " parts"
                  : (root.sketch?.length ?? 0) + " strokes & shapes"}
              </span>
              {ask && (
                <button
                  className="rounded border border-white/20 px-2 py-1"
                  onClick={() => ask(surfaceLabels[kind] + " source")}
                >
                  Ask Copilot
                </button>
              )}
            </div>
            <textarea
              key={kind}
              aria-label={surfaceLabels[kind] + " source"}
              spellCheck={false}
              autoCapitalize="off"
              disabled={paused || busy}
              maxLength={48000}
              className="min-h-0 w-full flex-1 resize-none bg-[#101c27] p-4 font-mono text-[13px] leading-6 text-slate-100 outline-none"
              value={content.source}
              onChange={(e) => patch({ source: e.target.value }, "source")}
            />
            <p className="bg-[#172632] px-4 py-2 text-xs text-stone-200">
              Use <code>lab.draw(ctx, x, y, size, angle)</code> to draw your
              artwork. Preview runs offline.
            </p>
          </>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          <div className="mx-auto max-w-4xl space-y-3">
            {sound ? (
              <div className="rounded-xl border border-stone-200 bg-white p-5">
                <div className="mb-2 text-lg font-semibold">
                  {kind === "audio" ? "Narration" : "Soundtrack"}
                </div>
                <p className="text-xs text-stone-600">
                  {kind === "audio"
                    ? "Write the words you want to hear. Try the browser voice before choosing a model."
                    : "Set the mood, pace and instruments. You can use a drawing as a reference with supported models."}
                </p>
                {kind === "audio" && (
                  <div className="mt-3 flex gap-1">
                    <button
                      className="studio-btn bg-teal-50"
                      disabled={!prompt || paused}
                      onClick={() => {
                        if (!window.speechSynthesis) {
                          warn("This browser cannot preview speech.");
                          return;
                        }
                        window.speechSynthesis.cancel();
                        speech.current = new SpeechSynthesisUtterance(prompt);
                        window.speechSynthesis.speak(speech.current);
                      }}
                    >
                      <Play size={13} />
                      Preview speech
                    </button>
                    <button
                      className="studio-btn"
                      onClick={() => window.speechSynthesis?.cancel()}
                    >
                      Stop
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Storyboard
                key={kind}
                id={room?.id}
                title={content.title}
                enabled={enabled}
                imageOnly={kind === "image"}
                drawing={drawing}
                shots={studio.video?.shots}
                paused={paused}
                change={(shots, field) => patch({ shots }, field)}
              />
            )}
            <fieldset
              disabled={paused}
              className="space-y-2 rounded-xl border border-stone-200 bg-white p-3"
            >
              <label className="block text-xs font-medium">
                {kind === "audio" ? "Script" : "Describe the " + kind}
                <textarea
                  aria-label={kind === "audio" ? "Script" : "Describe the " + kind}
                  rows={3}
                  maxLength={2400}
                  value={prompt}
                  onChange={(e) => patch({ prompt: e.target.value }, "prompt")}
                  className="mt-2 w-full rounded-lg border border-stone-200 p-2 text-sm font-normal"
                />
              </label>
              {enabled && !paused ? (
                <MediaTools
                  addFile={addFile}
                  hasArt={
                    !!drawing?.length ||
                    (kind === "video" &&
                      !!studio.video?.shots.some((s) => s.sketch?.length))
                  }
                  id={room?.id}
                  reference={references}
                  referenceKey={JSON.stringify([
                    drawing,
                    kind === "video" ? studio.video?.shots : null,
                  ])}
                  title={content.title}
                  kind={kind === "game" || kind === "web" ? "image" : kind}
                  prompt={[prompt, sequence].filter(Boolean).join("\n")}
                />
              ) : (
                <p className="text-xs text-stone-500">
                  Library transfers are off for this lesson.
                </p>
              )}
            </fieldset>
          </div>
        </div>
      )}
    </div>
  );
}
