export function splitPresentation(content: string) {
  return content
    .split(/--- Slide \d+ ---/g)
    .map((slide) => slide.trim())
    .filter(Boolean);
}

export function parseWorkbookPreview(content: string) {
  return content
    .split(/^## Sheet: /gm)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const newline = part.indexOf("\n");
      const name = newline >= 0 ? part.slice(0, newline).trim() : part;
      const csv = newline >= 0 ? part.slice(newline + 1) : "";
      return {
        name,
        rows: parseCsv(csv).slice(0, 500),
      };
    });
}

function parseCsv(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];
    if (char === '"') {
      if (quoted && csv[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && csv[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

export type PresentationPage = {
  draw?: (context: CanvasRenderingContext2D, signal: AbortSignal) => Promise<void>;
  title: string;
  text?: string;
  rows?: string[][];
  image?: string;
};

export function presentationPages(preview: {
  kind: string;
  content?: string;
  textPreview?: string | null;
  artifacts?: Array<{ kind: string; url?: string; pageNumber?: number | null }>;
}): PresentationPage[] {
  const source = (preview.content || preview.textPreview || "").slice(0, 100_000);
  if (preview.kind === "spreadsheet") {
    const pages: PresentationPage[] = [];
    for (const sheet of parseWorkbookPreview(source)) {
      const header = sheet.rows[0];
      if (!header) continue;
      const width = Math.min(60, Math.max(...sheet.rows.map(r => r.length)));
      for (let column = 0; column < width; column += 5) {
        for (let row = 1; row < Math.max(2, sheet.rows.length); row += 8) {
          const rows = [header, ...sheet.rows.slice(row, row + 8)].map(cells =>
            cells.slice(column, column + 5).map(text => text.slice(0, 120)));
          pages.push({ title: sheet.name.slice(0, 80) + (rows.length > 1 ? " · Rows " + (row + 1) + "–" +
            (row + rows.length - 1) : " · Headers") + " · Columns " + (column + 1) + "–" + Math.min(column + 5, width), rows });
          if (pages.length >= 100) return pages;
        }
      }
    }
    return pages;
  }
  const images = (preview.artifacts ?? []).filter(p => p.url &&
    (p.kind === "presentation_slide_image" || p.kind === "pdf_page_image"))
    .sort((a, b) => (a.pageNumber || 0) - (b.pageNumber || 0));
  if (images.length) return images.slice(0, 100).map((p, i) => ({
    title: (p.kind === "pdf_page_image" ? "Page " : "Slide ") + (p.pageNumber || i + 1), image: p.url,
  }));
  if (preview.kind === "presentation") {
    // The Library extractor appends private PowerPoint notes to text-only
    // previews. Keep them out of every presentation and narration path.
    return splitPresentation(source).slice(0, 100)
      .map((text, i) => ({ title: "Slide " + (i + 1), text: text.split(/^\s*Notes:\s*$/im, 1)[0].trim().slice(0, 1200) }))
      .filter(page => page.text);
  }
  return [];
}
