// Use a single frame for animated files and never persist a temporary blob URL.
export async function stillImage(file: File) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG, WebP or GIF under 10 MB.");
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("Could not open this image. Choose another file.");
  });
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(448, side);
    canvas
      .getContext("2d")!
      .drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        canvas.width,
        canvas.height
      );
    return canvas.toDataURL("image/png");
  } finally {
    image.close();
  }
}

export async function uploadPortrait(image: string) {
  const body = new FormData();
  body.append("file", await (await fetch(image)).blob(), "portrait.png");
  const response = await fetch("/api/agents/portrait", { method: "POST", body });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.data?.url)
    throw new Error(data?.message || data?.error || "Image upload failed. Try again.");
  return data.data.url as string;
}
