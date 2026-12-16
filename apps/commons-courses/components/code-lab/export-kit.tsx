import { useRef, useState } from "react";
import { PackageOpen, Download, LoaderCircle, X } from "lucide-react";
import type { Project } from "@/lib/code-lab/project";
import { boards } from "@/lib/code-lab/project";
import { portableDemo } from "@/lib/code-lab/kit";
import { sketchFile, sketchImage } from "./sketch-art";
import { downloadBlob } from "./creative-cloud";
import { frontSketch } from "@/lib/code-lab/sketch-design";

const supported = /\.(mp4|webm|ogg|mp3|wav|m4a|aac|flac|png|jpe?g|webp|gif)$/i;
export function ExportKit({
  root,
  title,
  files,
  update,
}: {
  root: Project;
  title: string;
  files: File[];
  update: (files: File[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const [label, rename] = useState("");
  const [include, select] = useState(true);
  const hasModel = !!root.model?.items.length;
  const hasDevice = root.device || boards[root.board].pins.length;
  async function prepare() {
    if (busy) return;
    report("");
    wait(true);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const p = include ? root : { ...root, annotations: undefined };
      const attachments = files.map((file, index) => {
        if (
          !supported.test(file.name) ||
          !/^((audio|video|image)\/)/.test(file.type)
        )
          throw Error("Attach a supported image, audio or video file.");
        const path =
          "media/" +
          (index + 1) +
          "-" +
          file.name.replace(/[^a-zA-Z0-9.-]+/g, "-").slice(-120);
        zip.file(path, file);
        return { kind: file.type.split("/")[0], path };
      });
      if (files.reduce((s, f) => s + f.size, 0) > 150 * 1024 * 1024)
        throw Error("Keep attached media below 150 MB.");
      const art = p.sketch?.length
        ? await sketchImage(p.sketch, 960, true)
        : "";
      const contents = portableDemo(p, label, art, attachments);
      for (const [path, source] of Object.entries(contents))
        zip.file(path, source);
      if (art) {
        zip.file("art/sketch.svg", await sketchFile(p.sketch!, "svg"));
        zip.file("art/sketch.png", await sketchFile(p.sketch!, "png"));
      }
      if (p.model?.items.length) {
        const { assemblyFiles } = await import("./model-files");
        await assemblyFiles(p.model, (path, file) => zip.file(path, file));
      }
      const video = p.studio?.video;
      if (video)
        for (const [i, shot] of video.shots.entries()) {
          const shapes =
            shot.sketch ??
            (p.model?.items.length ? frontSketch(p.model) : p.sketch);
          if (!shot.clip && shapes?.length)
            zip.file(
              "story/frame-" + String(i + 1).padStart(2, "0") + ".png",
              await sketchFile(shapes, "png", 1280),
            );
        }
      const name = label.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 72);
      const zipFile = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 3 },
      });
      downloadBlob(zipFile, (name || "CommonLab") + ".zip");
      dialog.current?.close();
    } catch (e) {
      report((e as Error).message || "Could not package this project.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className="studio-btn"
        aria-label="Export kit"
        title="Download demo and project files"
        onClick={() => {
          report("");
          rename(
            root.studio?.game?.title ??
              root.model?.name ??
              root.studio?.web?.title ??
              title,
          );
          dialog.current?.showModal();
        }}
      >
        <PackageOpen size={16} />
        <span className="hidden 2xl:inline">Export kit</span>
        {files.length > 0 && files.length}
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(94vw,470px)] space-y-3 rounded-2xl bg-white p-5 text-sm shadow-xl backdrop:bg-black/30"
      >
        <header className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Export project kit</h2>
          <button
            aria-label="Close export kit"
            className="lab-tool"
            onClick={() => dialog.current?.close()}
          >
            <X size={16} />
          </button>
        </header>
        <label className="block text-xs font-medium">
          Demo title
          <input
            className="mt-1 w-full rounded-lg border border-stone-200 p-2 text-sm"
            aria-label="Demo title"
            value={label}
            maxLength={100}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <ul className="list-disc space-y-1 pl-4 text-xs leading-5 text-stone-600">
          <li>Offline demo, editable project and source files</li>
          {!!root.sketch?.length && <li>SVG drawing and PNG artwork</li>}
          {hasModel && (
            <li>
              GLB assembly and STL files in mm for the model and each part.
              Check dimensions, shells and clearances in your slicer.
            </li>
          )}
          {!!hasDevice && (
            <li>
              Code, parts CSV and wiring CSV with JSON netlist. Review the
              simulation against your physical board before use.
            </li>
          )}
          {root.studio?.video && (
            <li>
              Storyboard, frame images and WebVTT. Attach exported video to
              include playback.
            </li>
          )}
        </ul>
        {!!root.annotations?.length && (
          <label className="flex gap-2 text-xs">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => select(e.target.checked)}
            />
            Include project annotations
          </label>
        )}
        <label className="block rounded-lg border border-dashed p-3 text-xs">
          Attach images, audio or video for this demo
          <input
            type="file"
            className="mt-1 block w-full"
            multiple
            accept="audio/*,video/*,image/*"
            onChange={(e) => {
              update([...files, ...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </label>
        {files.map((file, i) => (
          <div
            className="flex items-center justify-between gap-2 text-xs"
            key={i}
          >
            <span className="truncate">{file.name}</span>
            <button onClick={() => update(files.filter((_, j) => i !== j))}>
              Remove
            </button>
          </div>
        ))}
        <p className="text-xs text-stone-500">
          Review the contents before sharing. Attachments stay in this tab until
          export. Extract the ZIP and open index.html to present.
        </p>
        {error && (
          <p className="text-xs text-red-700" role="alert">
            {error}
          </p>
        )}
        <button
          className="studio-btn bg-[#b8f56d]"
          disabled={busy || !label.trim()}
          onClick={prepare}
        >
          {busy ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <Download size={14} />
          )}
          {busy ? "Packaging…" : "Download ZIP"}
        </button>
      </dialog>
    </>
  );
}
