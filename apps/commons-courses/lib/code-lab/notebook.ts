import { z } from "zod";

export type Cell = { title: string; source: string; markdown: boolean };
export type CellResult = {
  index: number;
  text: string;
  plot: number[];
  error?: string;
};

export function splitCells(code: string): Cell[] {
  const chunks = code.replace(/\r\n/g, "\n").split(/^# %%[ \t]*/m);
  const prefix = chunks.shift()!;
  const cells = chunks.map((block) => {
    const [header, ...lines] = block.split("\n");
    return {
      title: header.replace(/^\[markdown\]\s*/, "").trim(),
      markdown: header.startsWith("[markdown]"),
      source: lines.join("\n").replace(/\n$/, ""),
    };
  });
  if (prefix.trim() || !cells.length)
    cells.unshift({ title: "Python", source: prefix, markdown: false });
  return cells;
}
export function packCells(cells: Cell[]) {
  return cells
    .map(
      (c) =>
        "# %% " +
        (c.markdown ? "[markdown] " : "") +
        c.title.replace(/[\r\n]/g, " ") +
        "\n" +
        c.source,
    )
    .join("\n");
}

export function notebookFile(code: string) {
  const cells = splitCells(code);
  if (code.includes("plot("))
    cells.unshift({
      title: "Plot helper",
      markdown: false,
      source:
        "import matplotlib.pyplot as plt\ndef plot(values):\n    plt.plot(values)\n    plt.show()",
    });
  return JSON.stringify(
    {
      nbformat: 4,
      nbformat_minor: 4,
      metadata: {
        kernelspec: {
          name: "python3",
          language: "python",
          display_name: "Python 3",
        },
      },
      cells: cells.map((c) => ({
        cell_type: c.markdown ? "markdown" : "code",
        metadata: { title: c.title },
        source: c.source,
        ...(c.markdown ? {} : { execution_count: null, outputs: [] }),
      })),
    },
    null,
    2,
  );
}

export function readNotebook(input: unknown) {
  const notebook = z
    .object({
      cells: z
        .array(
          z.object({
            cell_type: z.enum(["code", "markdown"]),
            metadata: z
              .object({ title: z.string().max(120).optional() })
              .optional(),
            source: z.union([z.string(), z.array(z.string())]),
          }),
        )
        .min(1)
        .max(40),
    })
    .parse(input);
  return packCells(
    notebook.cells
      .filter(
        (c) =>
          !(
            c.metadata?.title === "Plot helper" &&
            String(c.source).startsWith(
              "import matplotlib.pyplot as plt\ndef plot(values):",
            )
          ),
      )
      .map((c, i) => ({
        title: c.metadata?.title ?? "Cell " + (i + 1),
        markdown: c.cell_type === "markdown",
        source: Array.isArray(c.source) ? c.source.join("") : c.source,
      })),
  );
}
