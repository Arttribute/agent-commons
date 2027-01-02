"use client";
import { useEffect, useRef, useState } from "react";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import {
  designKind,
  thumbnailViewport,
  type ArtifactPreview,
  type ArtifactRef,
} from "@/lib/artifacts";
import { ArtifactIcon } from "./artifact-icon";

export function canRender(
  artifact: Pick<ArtifactRef, "name" | "kind" | "mimeType"> & {
    source?: string;
  },
) {
  return Boolean(
    designKind(artifact.name) ||
    artifact.kind === "app" ||
    artifact.source === "code_project" ||
    artifact.mimeType === "text/html" ||
    /\.(html?|jsx|tsx)$/i.test(artifact.name || ""),
  );
}

type Frame = { html: string } | { image: Blob | string };
const queue: (() => void)[] = [];
let active = 0;
function pump() {
  while (queue.length && active < 3) queue.shift()?.();
}
function schedule(job: () => Promise<void>) {
  const start = () => {
    active++;
    void job().finally(() => {
      active--;
      pump();
    });
  };
  queue.push(start);
  pump();
  return () => {
    const index = queue.indexOf(start);
    if (index >= 0) queue.splice(index, 1);
  };
}

// Use the same compiled page as the Studio, in an opaque, non-interactive
// frame. Block network dependencies, permissions and autoplay. Freeze ordinary
// animation loops after their first frames so a wall of games stays quiet.
function snapshot(html: string) {
  const policy =
    "default-src 'none'; img-src data: blob:; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' data:; font-src data:; form-action 'none'; base-uri 'none'";
  const bootstrap = `<meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">
  <script>
  (function(){
    const start=performance.now(),raf=requestAnimationFrame.bind(window),later=setTimeout.bind(window),repeat=setInterval.bind(window);
    window.requestAnimationFrame=cb=>performance.now()-start<1800?raf(cb):0;
    window.setInterval=(cb,t,...args)=>{const id=repeat(cb,Math.max(t,32),...args);later(()=>clearInterval(id),1800);return id};
    later(()=>document.getAnimations().forEach(a=>a.pause()),1800);
  })();
  </script>`;
  return (
    "<!doctype html>" +
    bootstrap +
    html
      .replace(/<!doctype[^>]*>/i, "")
      .replace(/<meta\s+[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, "")
  );
}

async function render(p: ArtifactPreview): Promise<Frame | undefined> {
  if (designKind(p.name)) {
    const { readDesign } = await import("@/lib/designs");
    const d = readDesign(p.content);
    if (!d || d.kind === "firmware") return;
    const assembly =
      d.kind === "model" ? d : d.kind === "circuit" ? d.model : undefined;
    if (assembly) {
      const { modelThumbnail } =
        await import("../../../commons-courses/components/code-lab/model-files");
      const image = modelThumbnail(assembly);
      return image ? { image } : undefined;
    }
    const { exportBlob } = await import("@/components/design/export");
    return { image: await exportBlob(d, "svg") };
  }
  if (p.interactivePreview?.type === "html" && p.interactivePreview.compiled)
    return { html: snapshot(p.interactivePreview.html) };
}

export function RenderedThumbnail({
  item,
  preview,
}: {
  item: ArtifactRef;
  preview?: ArtifactPreview;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [frame, setFrame] = useState<{ html: string } | { image: string }>();
  const [bounds, setBounds] = useState<DOMRectReadOnly>();
  const viewport = bounds && thumbnailViewport(bounds.width, bounds.height);
  const { fileId, name } = item;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([e]) =>
      setVisible(e.isIntersecting),
    );
    const size = new ResizeObserver(([e]) => setBounds(e.contentRect));
    observer.observe(node);
    size.observe(node);
    return () => {
      observer.disconnect();
      size.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!visible || !fileId || designKind(name) === "firmware") return;
    const c = new AbortController();
    let url: string | undefined;
    const cancel = schedule(async () => {
      try {
        const p =
          preview ??
          (await desktopApiFetch(
            "/api/library/" + encodeURIComponent(fileId) + "/preview",
            { signal: c.signal, cache: "no-store" },
          ).then(async (r) => {
            if (!r.ok) throw Error();
            const data = await r.json();
            return (data.data ?? data) as ArtifactPreview;
          }));
        if (!p || c.signal.aborted || p.itemId !== fileId) return;
        const result = await render(p);
        if (!result || c.signal.aborted) return;
        if ("html" in result) setFrame(result);
        else
          setFrame({
            image:
              typeof result.image === "string"
                ? result.image
                : (url = URL.createObjectURL(result.image)),
          });
      } catch {
        /* An unavailable renderer leaves the file mark visible. */
      }
    });
    return () => {
      cancel();
      c.abort();
      if (url) URL.revokeObjectURL(url);
      setFrame(undefined);
    };
  }, [fileId, name, preview, visible]);
  return (
    <span
      ref={ref}
      aria-hidden
      className="pointer-events-none relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-white to-stone-100"
    >
      {frame && "image" in frame ? (
        <img
          alt=""
          className="size-full object-contain p-1"
          src={frame.image}
        />
      ) : frame && "html" in frame && viewport ? (
        <iframe
          tabIndex={-1}
          title="Application thumbnail"
          inert
          sandbox="allow-scripts"
          allow="camera 'none'; microphone 'none'; geolocation 'none'; autoplay 'none'; fullscreen 'none'; display-capture 'none'"
          referrerPolicy="no-referrer"
          srcDoc={frame.html}
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-none bg-[#fff]"
          style={{
            width: viewport.width,
            height: viewport.height,
            transform: "scale(" + viewport.scale + ")",
          }}
        />
      ) : (
        <ArtifactIcon artifact={item} className="size-5 text-stone-500" />
      )}
    </span>
  );
}
