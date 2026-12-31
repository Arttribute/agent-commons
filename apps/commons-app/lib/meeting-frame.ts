import type { PresentationPage } from "./tools/presentation-pages";

function fit(ctx: CanvasRenderingContext2D, s: string, width: number) {
  let text = s.trim().slice(0, 150);
  while (text && ctx.measureText(text).width > width - 32) text = text.slice(0, -1);
  return text.length < s.trim().length ? text + "…" : text;
}

// Flatten the selected image and discard metadata. Do not load a web document,
// forward the signed source URL, or use a capture of the owner's desktop.
export async function meetingFrame(page: PresentationPage, signal: AbortSignal) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error();
  ctx.fillStyle = "#181818";
  ctx.fillRect(0, 0, 1600, 900);
  if (page.draw) await page.draw(ctx, signal);
  else if (page.image) {
    const url = new URL(page.image, location.origin);
    const local = url.origin === location.origin;
    if (!local && url.protocol !== "blob:" && !/^data:image\/(?:jpeg|png|webp);base64,/i.test(page.image) &&
        (url.protocol !== "https:" || !/(?:^|\.)(?:amazonaws\.com|cloudfront\.net|agentcommons\.io|supabase\.co)$/.test(url.hostname))) throw new Error();
    const res = await fetch(url, { cache: "no-store", signal, credentials: local ? "same-origin" : "omit",
      referrerPolicy: "no-referrer", redirect: "error" });
    if (!res.ok || Number(res.headers.get("content-length")) > 12_000_000) throw new Error();
    const blob = await res.blob();
    if (blob.size > 12_000_000 || !/^image\/(?:jpeg|png|webp)$/i.test(blob.type)) throw new Error();
    const img = await createImageBitmap(blob);
    try {
      if (img.width * img.height > 32_000_000) throw new Error();
      const scale = Math.min(1600 / img.width, 900 / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (1600 - w) / 2, (900 - h) / 2, w, h);
    } finally { img.close(); }
  } else {
    ctx.fillStyle = "#c6eeb9";
    ctx.font = "600 32px system-ui";
    ctx.fillText(fit(ctx, page.title, 1450), 76, 91);
    if (page.rows) {
      const width = 1448 / Math.max(1, ...page.rows.map(row => row.length));
      page.rows.forEach((row, i) => {
        const y = 143 + i * 76;
        ctx.fillStyle = i === 0 ? "#daf4d2" : i % 2 ? "#292a29" : "#202220";
        ctx.fillRect(76, y, 1448, 76);
        ctx.fillStyle = i === 0 ? "#132113" : "#fafaf8";
        ctx.font = (i === 0 ? "600 " : "") + "27px system-ui";
        row.forEach((cell, j) => ctx.fillText(fit(ctx, cell, width - 20), 94 + width * j, y + 48));
      });
    } else {
      ctx.fillStyle = "#fafaf8";
      const lines: string[] = [];
      ctx.font = "500 46px system-ui";
      for (const paragraph of (page.text ?? "").split("\n")) {
        let line = "";
        for (const word of paragraph.trim().split(/\s+/)) {
          if (line && ctx.measureText(line + " " + word).width > 1410) { lines.push(line); line = ""; }
          line += (line ? " " : "") + word;
        }
        if (line) lines.push(line);
      }
      lines.slice(0, 10).forEach((line, index) => ctx.fillText(fit(ctx, line, 1450), 76, 198 + index * 66));
      if (lines.length > 10) ctx.fillText("…", 76, 850);
    }
  }
  const jpeg = canvas.toDataURL("image/jpeg", .88);
  if (!jpeg.startsWith("data:image/jpeg;base64,") || jpeg.length > 1_700_000) throw new Error();
  return jpeg;
}

// There is no navigation to a file or public viewer. Only the flattened frame
// crosses into this tab. If it has navigated elsewhere, never write to it again.
export function showMeetingFrame(previous: Window | null, jpeg: string) {
  let target: Window | null = null;
  if (previous && !previous.closed) {
    try { if (previous.location.href === "about:blank" && previous.document.body.dataset.agc === "presentation") target = previous; }
    catch { /* User navigated the tab. */ }
  }
  if (!target) {
    target = window.open("about:blank", "_blank");
    if (!target) throw new Error();
    target.opener = null;
    const doc = target.document;
    doc.title = "Agent Commons · Presentation";
    doc.body.dataset.agc = "presentation";
    doc.body.style.cssText = "background:#141414;margin:0;overflow:hidden";
    const frame = doc.createElement("img");
    frame.alt = "Approved presentation";
    frame.style.cssText = "display:block;width:100vw;height:100vh;object-fit:contain";
    doc.body.replaceChildren(frame);
  }
  target.document.images[0].src = jpeg;
  return target;
}

export function closeMeetingFrame(target: Window | null) {
  try {
    if (target && !target.closed && target.location.href === "about:blank" && target.document.body.dataset.agc === "presentation") target.close();
  } catch { /* Other origins are never touched. */ }
}
