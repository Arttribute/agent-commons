export type ArtifactRef = {
  fileId: string;
  name?: string;
  mimeType?: string;
  kind?: string;
  sizeBytes?: number;
  status?: string;
  textPreview?: string | null;
};

export type ArtifactPreview = {
  itemId: string;
  name: string;
  description?: string | null;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  source: string;
  textPreview?: string | null;
  metadata?: Record<string, unknown>;
  content?: string;
  totalChars?: number;
  truncated?: boolean;
  artifacts?: Array<{
    artifactId: string;
    kind: string;
    mimeType: string;
    pageNumber?: number | null;
    width?: number | null;
    height?: number | null;
    url?: string;
  }>;
  download?: {
    itemId: string;
    name: string;
    mimeType: string;
    url: string;
    expiresInSeconds: number;
  };
  inline?: {
    itemId: string;
    name: string;
    mimeType: string;
    url: string;
    expiresInSeconds: number;
  };
  interactivePreview?:
    | {
        type: "html";
        html: string;
        compiled: true;
        warnings?: Array<{ message?: string } | string>;
      }
    | {
        type: "url";
        url: string;
        compiled: true;
        warnings?: Array<{ message?: string } | string>;
      }
    | { type: "unavailable"; error: string };
  codeProject?: {
    projectId: string;
    agentId: string;
    name: string;
    framework: string;
    entryFile: string;
    status: string;
    repositoryUrl?: string | null;
    files: Array<{
      path: string;
      content: string;
      mimeType: string;
      sizeBytes: number;
      version: number;
    }>;
  };
  createdAt: string;
  updatedAt: string;
};

const extensions: Record<string, string> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "DOCX",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "PPTX",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
};

/** Keep the complete app viewport inside the card, including on wide grids. */
export function thumbnailViewport(width: number, height: number) {
  if (width <= 0 || height <= 0) return;
  const scale = Math.min(width / 1100, height / 660);
  return { width: width / scale, height: height / scale, scale };
}

export function designKind(name?: string) {
  return name?.match(/\.(model|circuit|cad|sketch|firmware)\.json$/i)?.[1]?.toLowerCase();
}

/** Keep the storage suffix on the file and in downloads, out of design titles. */
export function artifactTitle(name: string) {
  return designKind(name) ? name.replace(/\.[a-z]+\.json$/i, "") || name : name;
}

export function artifactLabel(
  artifact: Pick<ArtifactRef, "name" | "mimeType" | "kind">,
) {
  const design = designKind(artifact.name);
  if (design) return design === "model" ? "3D" : design.toUpperCase();
  const byMime = artifact.mimeType ? extensions[artifact.mimeType] : undefined;
  if (byMime) return byMime;
  const extension = artifact.name?.split(".").pop();
  if (extension && extension.length <= 8 && extension !== artifact.name) {
    return extension.toUpperCase();
  }
  return (artifact.kind || "FILE").toUpperCase();
}

export function artifactKind(
  artifact: Pick<ArtifactRef, "name" | "mimeType" | "kind">,
) {
  const design = designKind(artifact.name);
  if (design) return design;
  if (artifact.kind) return artifact.kind;
  const mime = artifact.mimeType || "";
  const name = artifact.name || "";
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif)$/i.test(name)) return "image";
  if (mime.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(name)) return "video";
  if (mime.startsWith("audio/") || /\.(wav|mp3|m4a|ogg|flac)$/i.test(name)) return "audio";
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (/presentation|powerpoint/.test(mime) || /\.(pptx?|odp)$/i.test(name)) {
    return "presentation";
  }
  if (/spreadsheet|excel/.test(mime) || /\.(xlsx?|ods|csv)$/i.test(name)) {
    return "spreadsheet";
  }
  if (
    /wordprocessing|msword|opendocument\.text|rtf/.test(mime) ||
    /\.(docx?|odt|rtf)$/i.test(name)
  ) {
    return "document";
  }
  if (
    mime.startsWith("text/") ||
    /\.(md|txt|json|xml|html|css|tsx?|jsx?|py|sql|ya?ml)$/i.test(name)
  ) {
    return "text";
  }
  if (
    /zip|compressed|archive/.test(mime) ||
    /\.(zip|7z|rar|tar|gz)$/i.test(name)
  ) {
    return "archive";
  }
  return "other";
}

export function prettyBytes(bytes?: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

export function collectArtifactRefs(value: unknown): ArtifactRef[] {
  const found = new Map<string, ArtifactRef>();
  const visit = (node: unknown, depth: number) => {
    if (depth > 6 || node == null) return;
    if (Array.isArray(node)) {
      node.forEach((entry) => visit(entry, depth + 1));
      return;
    }
    if (typeof node === "string") {
      try {
        visit(JSON.parse(node), depth + 1);
      } catch {
        // Tool output is often plain prose; it is not an artifact manifest.
      }
      return;
    }
    if (typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    const fileId =
      typeof record.fileId === "string"
        ? record.fileId
        : typeof record.itemId === "string" &&
            (typeof record.mimeType === "string" ||
              typeof record.name === "string")
          ? record.itemId
          : undefined;
    if (fileId) {
      found.set(fileId, {
        fileId,
        name: typeof record.name === "string" ? record.name : undefined,
        mimeType:
          typeof record.mimeType === "string" ? record.mimeType : undefined,
        kind: typeof record.kind === "string" ? record.kind : undefined,
        sizeBytes:
          typeof record.sizeBytes === "number" ? record.sizeBytes : undefined,
        status: typeof record.status === "string" ? record.status : undefined,
        textPreview:
          typeof record.textPreview === "string" ? record.textPreview : null,
      });
    }
    Object.values(record).forEach((entry) => visit(entry, depth + 1));
  };
  visit(value, 0);
  return [...found.values()];
}

const CODE_FILE = /\.(?:tsx?|jsx?|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cpp|hpp|cs|php|css|scss|sql|sh|ya?ml|toml|json|xml|html?|vue|svelte|mmd|mermaid)$/i;

/** Source files and code projects, which get an icon instead of raw text. */
export function isCodeArtifact(artifact: Pick<ArtifactRef, "name" | "mimeType" | "kind">) {
  if (artifact.kind === "code" || artifact.kind === "code_project") return true;
  const mime = artifact.mimeType || "";
  return CODE_FILE.test(artifact.name || "") || /javascript|typescript|x-python|json|xml|html|css/.test(mime);
}

/** Documents that read best as a page, like a PDF thumbnail. */
export function isPagedDocument(artifact: Pick<ArtifactRef, "name" | "mimeType" | "kind">) {
  const kind = artifactKind(artifact);
  return kind === "document" || kind === "pdf" || kind === "presentation";
}

/** Mermaid diagram sources: .mmd/.mermaid files or a mermaid MIME type. */
export function isMermaid(artifact: Pick<ArtifactRef, "name" | "mimeType">) {
  return (
    /mermaid/i.test(artifact.mimeType || "") ||
    /\.(mmd|mermaid)$/i.test(artifact.name || "")
  );
}
