import type { Visual } from "@/lib/code-lab/vision";
import type { Sketch } from "@/lib/code-lab/sketch";
import { sketchImage } from "./sketch-art";

function jpeg(
  source: CanvasImageSource,
  w: number,
  h: number,
  limit = 1200,
): string {
  const scale = Math.min(1, limit / Math.max(w, h));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w * scale));
  out.height = Math.max(1, Math.round(h * scale));
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0, out.width, out.height);
  const url = out.toDataURL("image/jpeg", 0.87);
  return url.length > 490000 && limit > 480
    ? jpeg(source, w, h, Math.floor(limit * 0.7))
    : url;
}
async function render(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return jpeg(img, img.width, img.height);
}

// Read just the lab's active drawing surface. No DOM screenshot of messages,
// video feeds, sign-in information or unrelated tabs.
export async function workspaceView(items?: Sketch): Promise<Visual> {
  const root = document.querySelector(".lab-workspace");
  const visible = (e: Element) =>
    e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const svg = Array.from(
    root?.querySelectorAll<SVGSVGElement>(
      "svg.sketch-canvas, svg[aria-label='Interactive board and signal wires'], svg[data-lab-schematic]",
    ) ?? [],
  ).find(visible);
  const canvas = Array.from(
    root?.querySelectorAll<HTMLCanvasElement>(
      "canvas[data-lab-model], canvas[data-story]",
    ) ?? [],
  ).find(visible);
  const active = root?.querySelector<HTMLElement>("[data-lab-artifact]")
    ?.dataset.labArtifact;
  const surface =
    svg?.getAttribute("aria-label") ||
    (canvas?.hasAttribute("data-lab-model")
      ? "3D view"
      : (active ?? "Code and output"));
  const result: Visual = { surface };
  const preview = root?.querySelector<HTMLIFrameElement>("iframe[data-play]");
  if (preview?.contentWindow && visible(preview)) {
    const channel = new MessageChannel();
    try {
      const info = await new Promise<{
        frame?: string;
        text?: string;
        viewport?: string;
      }>((resolve) => {
        const timeout = setTimeout(() => resolve({}), 450);
        channel.port1.onmessage = (e) => {
          clearTimeout(timeout);
          resolve(e.data ?? {});
        };
        preview.contentWindow?.postMessage("lab-frame", "*", [channel.port2]);
      });
      if (
        typeof info.frame === "string" &&
        info.frame.length <= 490000 &&
        /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(info.frame)
      )
        result.frame = info.frame;
      if (typeof info.viewport === "string")
        result.viewport = info.viewport.slice(0, 180);
      if (typeof info.text === "string")
        result.previewText = info.text.slice(0, 900);
    } finally {
      channel.port1.close();
    }
  }
  try {
    if (svg) {
      const c = svg.cloneNode(true) as SVGSVGElement;
      const w = svg.clientWidth,
        h = svg.clientHeight;
      c.setAttribute("width", String(w));
      c.setAttribute("height", String(h));
      c.style.background = "white";
      c.style.fontFamily = "Arial,sans-serif";
      c.querySelectorAll("image, foreignObject,script").forEach((e) =>
        e.remove(),
      );
      result.viewport = [
        w + "×" + h,
        svg.querySelector("g")?.getAttribute("transform"),
        svg.getAttribute("viewBox"),
      ]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 180);
      result.selection = svg.dataset.selection?.split(",").filter(Boolean);
      const url = URL.createObjectURL(
        new Blob([new XMLSerializer().serializeToString(c)], {
          type: "image/svg+xml",
        }),
      );
      try {
        result.frame = await render(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    } else if (canvas) {
      if (canvas.dataset.shot)
        result.viewport = "Storyboard shot " + canvas.dataset.shot;
      canvas.dispatchEvent(new Event("lab-still"));
      result.frame = jpeg(canvas, canvas.width, canvas.height);
      if (canvas.dataset.selection)
        result.selection = [canvas.dataset.selection.slice(0, 80)];
    }
  } catch {
    /* Keep the structured geometry when a surface cannot be rasterized. */
  }
  if (
    items?.length &&
    (svg?.classList.contains("sketch-canvas") || !result.frame)
  ) {
    try {
      result.overview = await render(await sketchImage(items, 850));
    } catch {
      /* The coordinates are still sent. */
    }
  }
  return result;
}

// The optional frame is reviewed before sending. Stop capture immediately,
// even if the chooser is cancelled, the track ends or decoding fails.
export async function takeScreenStill() {
  if (!navigator.mediaDevices?.getDisplayMedia)
    throw Error("This browser cannot share a tab.");
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });
  const video = document.createElement("video");
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  let timer: number | undefined;
  try {
    await Promise.race([
      video.play().then(
        () =>
          new Promise<void>((resolve) => {
            if (video.requestVideoFrameCallback)
              video.requestVideoFrameCallback(() => resolve());
            else requestAnimationFrame(() => resolve());
          }),
      ),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error("No frame received.")),
          5500,
        );
      }),
    ]);
    return jpeg(video, video.videoWidth, video.videoHeight, 1500);
  } finally {
    clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }
}
