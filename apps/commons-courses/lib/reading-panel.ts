// Bounds apply to the space beside the course outline, not the whole window.
export const minReadingWidth = 320;
const minStageWidth = 360;

export function readingPanelSize(available: number, preferred?: number) {
  const max = Math.max(minReadingWidth, available - minStageWidth);
  const initial = Math.min(544, Math.round(available * 0.46));
  const requested = preferred !== undefined && Number.isFinite(preferred) ? preferred : initial;
  const width = Math.min(max, Math.max(minReadingWidth, Math.round(requested)));
  return { min: minReadingWidth, max, width };
}

export function readingPanelKey(key: string, available: number, width: number, step = 16) {
  const { min, max } = readingPanelSize(available);
  switch (key) {
    // The reading panel is to the right of the separator.
    case "ArrowLeft": return Math.min(max, width + step);
    case "ArrowRight": return Math.max(min, width - step);
    case "Home": return min;
    case "End": return max;
    default: return undefined;
  }
}
