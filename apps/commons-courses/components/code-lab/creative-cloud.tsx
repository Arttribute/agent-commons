import { commonsRequest } from "../commons-connection";
import { useEffect, useRef, useState } from "react";
import type {
  CloudAction,
  Job,
  MediaFile,
  MediaModel,
} from "@/lib/code-lab/cloud";
import { readImage } from "./sketch-art";
import {
  ArrowUpRight,
  Film,
  Library,
  LoaderCircle,
  Sparkles,
} from "lucide-react";

export async function cloud<T>(
  id: string | undefined,
  action: CloudAction,
): Promise<T> {
  const response = await commonsRequest("/api/code-lab/artifacts", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-commonlab-studio": "1" },
    body: JSON.stringify({ id, action }),
  });
  const data = await response
    .json()
    .catch(() => ({ error: "Try a smaller file." }));
  if (!response.ok)
    throw Error(data.error || "The service could not be reached.");
  return data;
}
export async function upload(
  id: string | undefined,
  blob: Blob,
  name: string,
  format: "png" | "webm" | "mp4" | "html",
) {
  if (blob.size > 2850000)
    throw Error(
      "This file is too big for a direct transfer. Download it and open it in your Library.",
    );
  return cloud<{ itemId: string }>(id, {
    op: "save",
    format,
    name,
    base64: (await readImage(blob)).split(",")[1],
  });
}
export function LibraryLink({
  itemId,
  children,
}: {
  itemId: string;
  children?: React.ReactNode;
}) {
  return (
    <a
      className="studio-btn bg-teal-50 text-teal-900"
      target="_blank"
      rel="noopener noreferrer"
      href={"https://www.agentcommons.io/library/" + encodeURIComponent(itemId)}
    >
      {children ?? "Edit in Library"}
      <ArrowUpRight size={13} />
    </a>
  );
}

type ModelOptions = Record<string, string | number | boolean>;
type Quote = {
  operation: "generate" | "transform";
  settings: ModelOptions;
  prompt: string;
  inputItemIds: string[];
  modelKey: string;
  requestId: string;
  estimatedCredits: number;
  fingerprint: string;
};
export function MediaTools({
  id,
  kind,
  prompt,
  reference,
  title,
  referenceKey,
  addFile,
  hasArt,
}: {
  addFile: (file: File) => void;
  hasArt: boolean;
  id?: string;
  kind: "image" | "video" | "audio" | "music";
  prompt: string;
  reference: () => Promise<Blob[]>;
  referenceKey: string;
  title: string;
}) {
  const [models, setModels] = useState<MediaModel[]>([]);
  const [chosen, choose] = useState("");
  const [settings, configure] = useState<ModelOptions>({});
  const [useArt, attach] = useState(hasArt && kind !== "audio");
  const [added, mark] = useState("");
  const [library, setLibrary] = useState<MediaFile[]>();
  const [picked, pick] = useState<MediaFile>();
  const [pending, setPending] = useState(false);
  const [issue, warn] = useState("");
  const [quote, estimate] = useState<Quote>();
  const [job, update] = useState<Job>();
  const running =
    job?.status === "queued" ||
    job?.status === "running" ||
    job?.status === "pending";
  const guard = useRef(false);
  const current = models.find((m) => m.modelKey === chosen);
  const acceptsArt = !!(
    current?.maxInputs && current.inputKinds.includes("image")
  );
  const sendArt = !picked && acceptsArt && useArt && hasArt;
  const operation =
    current?.operations.includes("transform") && (picked || sendArt)
      ? "transform"
      : "generate";
  const fingerprint = JSON.stringify([
    chosen,
    settings,
    operation,
    sendArt ? referenceKey : "",
    picked?.itemId,
    prompt,
  ]);
  const valid = quote?.fingerprint === fingerprint ? quote : undefined;
  useEffect(() => {
    if (!job || !running) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      cloud<Job>(id, { op: "status", jobId: job.jobId })
        .then((next) => {
          if (!cancelled) update(next);
        })
        .catch(() => {
          if (!cancelled) warn("Check your Library for the finished result.");
        });
    }, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [job, id, running]);
  async function safely(task: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setPending(true);
    warn("");
    try {
      await task();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      guard.current = false;
      setPending(false);
    }
  }
  async function catalog() {
    const { models } = await cloud<{ models: MediaModel[] }>(id, {
      op: "models",
      kind,
    });
    const options = models.filter(
      (m) =>
        m.operations.includes("generate") || m.operations.includes("transform"),
    );
    if (!options.length)
      throw Error(
        "No suitable model is available right now. Your work stays here.",
      );
    setModels(options);
    choose(
      (
        options.find(
          (m) =>
            /flash|flare/i.test(m.displayName) &&
            m.inputKinds.includes("image"),
        ) ??
        options.find((m) => m.inputKinds.includes("image")) ??
        options[0]
      ).modelKey,
    );
  }
  async function generate() {
    if (!current) return;
    if (valid) {
      const {
        prompt,
        modelKey,
        inputItemIds,
        estimatedCredits,
        requestId,
        settings,
        operation,
      } = valid;
      const next = await cloud<Job>(id, {
        op: "generate",
        prompt,
        modelKey,
        inputItemIds,
        approvedCredits: estimatedCredits,
        requestId,
        operation,
        settings,
      });
      estimate(undefined);
      update(next);
      return;
    }
    const inputItemIds: string[] = [];
    if (picked) {
      if (!current.inputKinds.includes(picked.kind))
        throw Error(
          "Choose a model that accepts " + picked.kind + " references.",
        );
      inputItemIds.push(picked.itemId);
    } else if (sendArt) {
      const images = await reference();
      if (images.length > current.maxInputs)
        throw Error(
          "This model accepts " +
            current.maxInputs +
            " reference(s). Choose a different model or select one item from your Library.",
        );
      if (images.length === 0)
        throw Error("Add a sketch or choose a reference in your Library.");
      for (const [i, blob] of images.entries())
        inputItemIds.push(
          (await upload(id, blob, title.slice(0, 70) + " " + (i + 1), "png"))
            .itemId,
        );
    }
    if (!current.operations.includes(operation))
      throw Error("Choose a reference for this model.");
    const payload = {
      modelKey: chosen,
      prompt,
      inputItemIds,
      settings,
      operation,
    } as const;
    const { estimatedCredits } = await cloud<{ estimatedCredits: number }>(id, {
      ...payload,
      op: "quote",
    });
    estimate({
      ...payload,
      estimatedCredits,
      requestId: crypto.randomUUID(),
      fingerprint,
    });
  }
  async function include(itemId: string) {
    const { url } = await cloud<{ url: string }>(id, {
      op: "download",
      itemId,
    });
    const file = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }).catch(() => null);
    if (!file?.ok)
      throw Error(
        "Download the item from Library, then attach it in Export kit.",
      );
    const blob = await file.blob();
    const formats: Record<string, string> = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/webp": "webp",
      "video/mp4": "mp4",
      "video/webm": "webm",
      "audio/mpeg": "mp3",
      "audio/mp3": "mp3",
      "audio/wav": "wav",
      "audio/x-wav": "wav",
      "audio/ogg": "ogg",
      "audio/mp4": "m4a",
      "audio/aac": "aac",
      "audio/webm": "webm",
    };
    const format = formats[blob.type.split(";")[0]];
    if (!format || blob.size > 80 * 1024 * 1024)
      throw Error("Download this file directly from Library.");
    addFile(new File([blob], title + "." + format, { type: blob.type }));
    mark(itemId);
  }
  function attachButton(itemId: string) {
    return (
      <button
        className="studio-btn"
        disabled={pending || added === itemId}
        onClick={() => safely(() => include(itemId))}
      >
        {added === itemId ? "Added to export" : "Add to export"}
      </button>
    );
  }
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-1">
        {!models.length && (
          <button
            className="studio-btn bg-teal-50"
            disabled={pending}
            onClick={() => safely(catalog)}
          >
            <Sparkles size={14} />
            Choose {kind} model
          </button>
        )}
        <button
          className="studio-btn"
          disabled={pending}
          onClick={() =>
            library
              ? setLibrary(undefined)
              : safely(async () =>
                  setLibrary(
                    (await cloud<{ items: MediaFile[] }>(id, { op: "library" }))
                      .items,
                  ),
                )
          }
        >
          <Library size={14} />
          My Library
        </button>
        {pending && <LoaderCircle size={15} className="animate-spin" />}
      </div>
      {library && (
        <div className="max-h-40 overflow-auto rounded-lg border border-stone-200 p-2">
          {library.length === 0 && "No recent images or videos."}
          {library.map((f) => (
            <div key={f.itemId} className="flex items-center gap-2">
              <button
                disabled={pending}
                className="min-w-0 flex-1 truncate text-left hover:underline"
                onClick={() => {
                  pick(f);
                  setLibrary(undefined);
                }}
              >
                {f.kind === "video" && <Film size={12} className="inline" />}{" "}
                {f.name}
              </button>
              {attachButton(f.itemId)}
              <LibraryLink itemId={f.itemId}>Edit</LibraryLink>
            </div>
          ))}
        </div>
      )}
      {picked && (
        <p>
          Reference · {picked.name}{" "}
          <button className="underline" onClick={() => pick(undefined)}>
            Remove
          </button>
        </p>
      )}
      {current && (
        <>
          <select
            aria-label="Media model"
            className="max-w-full rounded-md border p-2"
            value={chosen}
            disabled={pending || running}
            onChange={(e) => {
              choose(e.target.value);
              configure({});
            }}
          >
            {models.map((m) => (
              <option key={m.modelKey} value={m.modelKey}>
                {m.provider} · {m.displayName}
                {m.maxInputs ? " · up to " + m.maxInputs + " inputs" : ""}
              </option>
            ))}
          </select>
          <p className="text-stone-500">{current.description}</p>
          {acceptsArt && !picked && hasArt && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={useArt}
                onChange={(e) => attach(e.target.checked)}
              />
              Use project artwork as reference
            </label>
          )}
          {current.settings.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
              {current.settings.map((f) => {
                const value = settings[f.key] ?? f.default ?? "";
                const change = (v: string | number | boolean) =>
                  configure((old) => ({ ...old, [f.key]: v }));
                const cls = "block w-full min-w-0 border rounded-md p-2 mt-1";
                return (
                  <label key={f.key} title={f.help} className="min-w-0">
                    {f.label}
                    {f.type === "boolean" ? (
                      <input
                        className="ml-2"
                        type="checkbox"
                        checked={value === true || value === "true"}
                        onChange={(e) => change(e.target.checked)}
                      />
                    ) : f.options?.length ? (
                      <select
                        className={cls}
                        value={String(value)}
                        onChange={(e) =>
                          change(
                            f.type === "number"
                              ? Number(e.target.value)
                              : e.target.value,
                          )
                        }
                      >
                        {f.options.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className={cls}
                        maxLength={1200}
                        type={f.type === "number" ? "number" : "text"}
                        min={f.min}
                        max={f.max}
                        value={String(value)}
                        onChange={(e) =>
                          change(
                            f.type === "number"
                              ? Number(e.target.value)
                              : e.target.value,
                          )
                        }
                      />
                    )}
                  </label>
                );
              })}
            </div>
          )}
          <p className="text-stone-600">
            {valid
              ? "Review the estimated credits before starting. Usage may vary."
              : picked
                ? "Use the selected Library item as the reference."
                : !sendArt
                  ? "An estimate uses the prompt and settings. Review the credits before generating."
                  : "Getting an estimate saves the reference artwork to your Library. Generation requires a separate approval."}
          </p>
          <button
            disabled={pending || running || !prompt.trim()}
            className="studio-btn bg-[#b8f56d]"
            onClick={() => safely(generate)}
          >
            {valid
              ? "Generate · " + valid.estimatedCredits + " credits"
              : !sendArt
                ? "Get estimate"
                : "Save references & get estimate"}
          </button>
        </>
      )}
      {job && (
        <div role="status">
          {job.outputItemId ? (
            <>
              <LibraryLink itemId={job.outputItemId}>
                Open {kind} in Library
              </LibraryLink>
              {attachButton(job.outputItemId)}
            </>
          ) : running ? (
            "Generating · your result will appear in your Library."
          ) : (
            "Generation " + job.status
          )}
        </div>
      )}
      {issue && (
        <p role="alert" className="text-red-700">
          {issue}
        </p>
      )}
    </div>
  );
}
export function downloadBlob(blob: Blob, name: string) {
  const anchor = document.createElement("a");
  anchor.download = name;
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
