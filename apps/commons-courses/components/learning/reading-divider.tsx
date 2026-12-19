import { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { readingPanelKey, readingPanelSize } from "@/lib/reading-panel";

const storageKey = "commonlab.lesson.readingWidth";

export function useReadingDivider(panelId?: string) {
  const divider = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [available, setAvailable] = useState(0);
  const [preferred, setPreferred] = useState<number | undefined>(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (saved > 0 && Number.isFinite(saved)) return saved;
    } catch { /* Storage is optional in private browsing. */ }
  });
  const { min, max, width } = readingPanelSize(available, preferred);

  useEffect(() => {
    const container = divider.current?.parentElement;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(container);
    return () => observer.disconnect();
  }, [panelId]);

  function commit(next?: number) {
    setPreferred(next);
    try {
      if (next === undefined) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, String(next));
    } catch { /* Resizing still works without storage. */ }
  }

  const handle = panelId ? (
    <div
      ref={divider}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize lesson panel"
      aria-controls={panelId}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels wide`}
      title="Drag or use the arrow keys to resize. Double-click to reset."
      tabIndex={0}
      className="group relative z-10 -mx-2.5 hidden w-5 shrink-0 cursor-col-resize touch-none select-none items-center justify-center focus-visible:outline-none lg:flex"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        setPreferred(readingPanelSize(available, start.width + start.x - event.clientX).width);
      }}
      onLostPointerCapture={() => {
        if (drag.current) commit(width);
        drag.current = null;
      }}
      onDoubleClick={() => commit()}
      onKeyDown={(event) => {
        const next = readingPanelKey(event.key, available, width, event.shiftKey ? 64 : 16);
        if (next === undefined) return;
        event.preventDefault();
        commit(next);
      }}
    >
      <div className="absolute inset-y-0 w-px bg-border group-hover:bg-stone-400 group-focus-visible:bg-stone-700" />
      <span className="relative flex h-10 w-4 items-center justify-center rounded-full border border-border bg-white text-stone-500 shadow-sm group-hover:border-stone-400 group-focus-visible:ring-2 group-focus-visible:ring-stone-800">
        <GripVertical aria-hidden className="h-4 w-4" />
      </span>
    </div>
  ) : null;

  return { handle, width: available && panelId ? width : undefined };
}
