import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, Minus, Plus, X, ZoomIn } from "lucide-react";
import { fitImage, gesture, maxImageScale, zoomImage, type Point } from "@/lib/image-zoom";
import { cn } from "@/lib/utils";

type ImageSource = { src: string; alt: string };

export function ZoomableImage({ src, alt }: ImageSource) {
  const [open, setOpen] = useState(false);
  const imageId = useId();
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label="Zoom image"
        aria-describedby={imageId}
        className="group flex min-h-0 w-full flex-1 cursor-zoom-in flex-col overflow-hidden rounded-xl border border-border bg-white focus-visible:outline-2 focus-visible:outline-offset-2"
        onClick={() => setOpen(true)}
      >
        <span className="mr-2 mt-2 inline-flex shrink-0 items-center gap-1.5 self-end rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-stone-700 transition-colors group-hover:bg-muted">
          <ZoomIn aria-hidden className="size-4" /> Zoom
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img id={imageId} src={src} alt={alt} className="min-h-0 w-full flex-auto object-contain" />
      </button>
      {open ? <ImageViewer src={src} alt={alt} onDismiss={() => setOpen(false)} /> : null}
    </>
  );
}

/** Lesson notes can link directly to additional screenshots. */
export function LessonImageLinks({ children }: { children: ReactNode }) {
  const [image, setImage] = useState<ImageSource | null>(null);
  return (
    <>
      <div
        onClick={(event) => {
          if (
            event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
            event.shiftKey || event.altKey || !(event.target instanceof Element)
          ) return;
          const link = event.target.closest<HTMLAnchorElement>("a[href]");
          if (
            !link || link.hasAttribute("download") || !/^https?:$/.test(link.protocol) ||
            !/\.(png|jpe?g|webp|avif|gif)$/i.test(link.pathname)
          ) return;
          event.preventDefault();
          setImage({ src: link.href, alt: link.textContent || "Lesson image" });
        }}
      >
        {children}
      </div>
      {image ? <ImageViewer {...image} onDismiss={() => setImage(null)} /> : null}
    </>
  );
}

const control = "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg hover:bg-muted focus-visible:outline-2 aria-disabled:opacity-40 aria-disabled:hover:bg-transparent";
const zoomStep = 1.5;

function ImageViewer({ src, alt, onDismiss }: ImageSource & { onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const [view, setView] = useState(fitImage);
  const [failed, setFailed] = useState(false);
  const canZoomIn = !failed && view.scale < maxImageScale;
  const canZoomOut = !failed && view.scale > 1;

  const move = useCallback((factor: number, from?: Point, to?: Point) => {
    const area = viewport.current;
    const img = image.current;
    if (!area || !img) return;
    const frame = {
      width: area.clientWidth,
      height: area.clientHeight,
      imageWidth: img.naturalWidth,
      imageHeight: img.naturalHeight,
    };
    setView((prev) => zoomImage(prev, frame, factor, from, to));
  }, []);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    const area = viewport.current!;
    modal.showModal();
    close.current?.focus();
    const observer = new ResizeObserver(() => move(1));
    observer.observe(area);
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 16);
      move(Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002)), relativePoint(area, event));
    }
    area.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      area.removeEventListener("wheel", wheel);
      modal.close();
    };
  }, [move]);

  return (
    <dialog
      ref={dialog}
      aria-label="Image viewer"
      onCancel={onDismiss}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        switch (event.key) {
          case "+": case "=": move(zoomStep); break;
          case "-": move(1 / zoomStep); break;
          case "0": setView(fitImage); break;
          case "ArrowLeft": move(1, fitImage, { x: 64, y: 0 }); break;
          case "ArrowRight": move(1, fitImage, { x: -64, y: 0 }); break;
          case "ArrowUp": move(1, fitImage, { x: 0, y: 64 }); break;
          case "ArrowDown": move(1, fitImage, { x: 0, y: -64 }); break;
          default: return;
        }
        event.preventDefault();
      }}
      className="fixed inset-0 m-auto h-dvh max-h-none w-full max-w-none flex-col overflow-hidden bg-white p-0 text-foreground open:flex"
    >
      <div className="flex shrink-0 items-center justify-between gap-1 border-b border-border px-1 py-1.5 text-sm font-medium sm:px-4">
        <p className="hidden flex-1 text-xs font-normal text-stone-600 md:block">
          <span className="pointer-coarse:hidden">Scroll to zoom</span>
          <span className="pointer-fine:hidden">Pinch to zoom</span>
          <span> · Drag to move</span>
        </p>
        <div className="flex items-center">
          {/* Keep keyboard focus inside the viewer when a zoom limit is reached. */}
          <button
            type="button"
            className={control}
            aria-label="Zoom out"
            title="Zoom out (−)"
            aria-disabled={!canZoomOut}
            tabIndex={canZoomOut ? 0 : -1}
            onClick={() => canZoomOut && move(1 / zoomStep)}
          >
            <Minus className="size-5" />
          </button>
          <output className="w-14 text-center tabular-nums">{Math.round(view.scale * 100)}%</output>
          <button
            type="button"
            className={control}
            aria-label="Zoom in"
            title="Zoom in (+)"
            aria-disabled={!canZoomIn}
            tabIndex={canZoomIn ? 0 : -1}
            onClick={() => canZoomIn && move(zoomStep)}
          >
            <Plus className="size-5" />
          </button>
          <button
            type="button"
            className={cn(control, "sm:ml-2")}
            title="Fit image (0)"
            disabled={failed}
            onClick={() => setView(fitImage)}
          >
            Fit
          </button>
        </div>
        <div className="flex items-center justify-end gap-1 md:flex-1">
          <a
            className={cn(control, "sm:px-3")}
            href={src}
            target="_blank"
            rel="noreferrer"
            aria-label="Open original"
            title="Open original in new tab"
          >
            <ExternalLink className="size-4" />
            <span className="hidden sm:inline">Open original</span>
          </a>
          <button
            ref={close}
            type="button"
            className={control}
            aria-label="Close image"
            title="Close (Esc)"
            onClick={onDismiss}
          >
            <X className="size-5" />
          </button>
        </div>
      </div>
      <div
        ref={viewport}
        className={cn(
          "relative min-h-0 flex-1 touch-none overflow-clip overscroll-contain select-none",
          view.scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
        )}
        onDoubleClick={(event) => {
          if (view.scale > 1) setView(fitImage);
          else move(2.5, relativePoint(event.currentTarget, event));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointers.current.size >= 2) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, relativePoint(event.currentTarget, event));
        }}
        onPointerMove={(event) => {
          const active = pointers.current;
          if (!active.has(event.pointerId)) return;
          const before = gesture([...active.values()]);
          active.set(event.pointerId, relativePoint(event.currentTarget, event));
          const after = gesture([...active.values()]);
          move(after.distance / before.distance, before.centre, after.centre);
        }}
        onLostPointerCapture={(event) => pointers.current.delete(event.pointerId)}
      >
        {failed ? (
          <p className="grid h-full place-items-center p-6 text-center">Couldn’t load this image. Try opening the original.</p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={image}
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="pointer-events-none absolute top-1/2 left-1/2 max-w-none object-contain"
            style={{
              width: view.scale * 100 + "%",
              height: view.scale * 100 + "%",
              transform: "translate(-50%, -50%) translate(" + view.x + "px, " + view.y + "px)",
            }}
          />
        )}
      </div>
    </dialog>
  );
}

function relativePoint(area: HTMLElement, event: { clientX: number; clientY: number }): Point {
  const { left, top, width, height } = area.getBoundingClientRect();
  return { x: event.clientX - left - width / 2, y: event.clientY - top - height / 2 };
}
