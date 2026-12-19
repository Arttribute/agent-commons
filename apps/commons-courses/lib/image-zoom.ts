export type Point = { x: number; y: number };
type View = Point & { scale: number };
type Frame = { width: number; height: number; imageWidth: number; imageHeight: number };

export const fitImage: View = { x: 0, y: 0, scale: 1 };
export const maxImageScale = 8;

// Coordinates are offsets from the centre of the viewing area. Keep the same
// point of the image under a moving finger, pinch midpoint or mouse cursor.
export function zoomImage(
  view: View,
  { width, height, imageWidth, imageHeight }: Frame,
  factor: number,
  from: Point = fitImage,
  to: Point = from,
): View {
  const scale = Math.min(maxImageScale, Math.max(1, view.scale * factor));
  if (scale === 1 || !width || !height || !imageWidth || !imageHeight) return fitImage;

  // Match object-contain. Empty space around a fitted image cannot be panned.
  const ratio = Math.min(width / imageWidth, height / imageHeight) * scale;
  function offset(axis: keyof Point, overflow: number) {
    if (overflow <= 0) return 0;
    const limit = overflow / 2;
    const next = to[axis] + (view[axis] - from[axis]) * (scale / view.scale);
    return Math.min(limit, Math.max(-limit, next));
  }
  return {
    scale,
    x: offset("x", imageWidth * ratio - width),
    y: offset("y", imageHeight * ratio - height),
  };
}

export function gesture([first, second]: Point[]) {
  if (!second) return { centre: first, distance: 1 };
  return {
    centre: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
  };
}
