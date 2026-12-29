// Keep small eyes and outlines legible even on 1x screens. The backing
// store never drops below display resolution, regardless of frame timing.
export function canvasSize(width: number, height: number, density: number) {
  const side = Math.max(width, height);
  const scale = Math.max(density || 1, side <= 64 ? 3 : side <= 120 ? 2 : 1);
  return { width: Math.ceil(width * scale), height: Math.ceil(height * scale) };
}

// Moving a window between displays or changing browser zoom can change pixel
// density while CSS dimensions stay fixed. Include paused and reduced-motion
// characters and share one listener across the whole list.
const listeners = new Set<() => void>();
let query: MediaQueryList | undefined;
let density = 0;

function observe() {
  query?.removeEventListener("change", checkDensity);
  density = window.devicePixelRatio;
  query = listeners.size && typeof window.matchMedia === "function"
    ? window.matchMedia(`(resolution: ${density}dppx)`) : undefined;
  query?.addEventListener("change", checkDensity);
}

// Some browsers report a new density before emitting a media query event.
// Check once per shared animation frame, including when a call is in progress.
export function checkDensity() {
  if (density === window.devicePixelRatio) return;
  observe();
  listeners.forEach((redraw) => redraw());
}

export function watchDensity(redraw: () => void) {
  listeners.add(redraw);
  if (listeners.size === 1) observe();
  return () => {
    listeners.delete(redraw);
    if (!listeners.size) observe();
  };
}
