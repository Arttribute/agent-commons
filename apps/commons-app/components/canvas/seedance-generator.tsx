"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Film, Loader2, X } from "lucide-react";
import {
  LibraryPickerDialog,
  type LibraryPickerItem,
} from "@/components/sessions/chat/library-picker-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage } from "@/lib/api-error";
import {
  type MediaCatalog,
  type MediaJob,
  type MediaModel,
  type MediaQuote,
  unwrapCanvasPayload,
} from "@/lib/canvas";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { formatCreditsExact } from "@/lib/format-credits";

const FLASH_MODEL = "byteplus:video:dreamina-seedance-2-5-flash-261115";
const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

async function canvasRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await desktopApiFetch(`/api/canvas/${path}`, {
    cache: "no-store",
    ...init,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(apiErrorMessage(payload, "Canvas request failed."));
  return unwrapCanvasPayload<T>(payload);
}

export function SeedanceGenerator({
  principalId,
  onGenerated,
}: {
  principalId: string;
  onGenerated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<MediaModel[]>();
  const [catalogError, setCatalogError] = useState("");
  const [modelKey, setModelKey] = useState("");
  const [prompt, setPrompt] = useState("");
  const [settings, setSettings] = useState<Record<string, string | boolean>>(
    {},
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [references, setReferences] = useState<LibraryPickerItem[]>([]);
  const [quote, setQuote] = useState<{
    body: string;
    value: MediaQuote;
    requestId: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [jobId, setJobId] = useState<string>();
  const [job, setJob] = useState<MediaJob>();
  const [pollError, setPollError] = useState("");
  const storageKey = `commons.seedance.pending.${principalId}`;

  const model = models?.find((entry) => entry.modelKey === modelKey);
  const generation = {
    modelKey,
    prompt: prompt.trim(),
    settings,
    inputItemIds: references.map((item) => item.itemId),
  };
  const body = JSON.stringify(generation);
  const confirmedQuote = quote?.body === body ? quote : undefined;
  const referenceMode = settings.referenceMode ?? "auto";
  const adaptiveFrameRatio =
    model?.modelId.startsWith("dreamina-seedance-2-5-") &&
    (referenceMode === "first_last" ||
      (referenceMode === "auto" &&
        references.length === 1 &&
        references[0].kind === "image"));

  useEffect(() => {
    if (!open || models) return;
    const controller = new AbortController();
    setCatalogError("");
    void canvasRequest<MediaCatalog>("models", { signal: controller.signal })
      .then((catalog) => {
        if (controller.signal.aborted) return;
        const available = catalog.models.filter(
          (entry) =>
            entry.provider === "byteplus" &&
            entry.modelId.startsWith("dreamina-seedance-") &&
            entry.available,
        );
        setModels(available);
        setModelKey(
          available.find((entry) => entry.modelKey === FLASH_MODEL)?.modelKey ??
            available[0]?.modelKey ??
            "",
        );
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setCatalogError(cause.message);
      });
    return () => controller.abort();
  }, [open, models]);

  useEffect(() => {
    setJobId(window.sessionStorage.getItem(storageKey) ?? undefined);
  }, [storageKey]);

  useEffect(() => {
    if (!jobId) return;
    const statusUrl = `/api/canvas/generations/${encodeURIComponent(jobId)}`;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await desktopApiFetch(statusUrl, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload: unknown = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (response.status === 404 || response.status === 403) {
          window.sessionStorage.removeItem(storageKey);
          setJobId(undefined);
          setJob(undefined);
          setError(
            apiErrorMessage(payload, "This generation is no longer available."),
          );
          return;
        }
        if (!response.ok)
          throw new Error("The job status could not be loaded.");
        const current = unwrapCanvasPayload<MediaJob>(payload);
        setJob(current);
        setPollError("");
        if (current.status !== "queued" && current.status !== "running") {
          window.sessionStorage.removeItem(storageKey);
          setJobId(undefined);
          window.dispatchEvent(new Event("credits-updated"));
          if (current.status === "completed") onGenerated();
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        setPollError("Could not check the job status. Retrying…");
      }
      timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [jobId, onGenerated, storageKey]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || jobId || !model || !prompt.trim()) return;
    setBusy(true);
    setError("");
    const request = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    };
    try {
      if (!confirmedQuote) {
        const value = await canvasRequest<MediaQuote>("quote", {
          ...request,
          body,
        });
        setQuote({ body, value, requestId: crypto.randomUUID() });
        return;
      }
      const created = await canvasRequest<MediaJob>("generations", {
        ...request,
        body: JSON.stringify({
          ...generation,
          requestId: confirmedQuote.requestId,
        }),
      });
      window.sessionStorage.setItem(storageKey, created.jobId);
      setJob(created);
      setJobId(created.jobId);
      setQuote(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed.");
    } finally {
      setBusy(false);
    }
  }

  const maximumReferences = (model?.maxInputs ?? 0) - references.length;
  const showJob = Boolean(job || jobId);
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="h-9 shrink-0">
            {jobId ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Film className="mr-2 h-4 w-4" />
            )}
            {jobId ? "Generating video" : "Generate video"}
          </Button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-lg p-0 sm:max-w-lg">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-4 pr-12">
            <DialogTitle>Generate video with Seedance</DialogTitle>
            <DialogDescription>
              Completed videos are saved to your private Library.
            </DialogDescription>
          </DialogHeader>
          {showJob ? (
            <div className="space-y-4 px-6 py-4">
              <div className="space-y-2 text-sm" role="status">
                {jobId ? (
                  <>
                    <p>
                      {job?.status === "queued"
                        ? "Queued for generation"
                        : "Generating video"}
                    </p>
                    <progress
                      className="w-full"
                      aria-label="Generation progress"
                      max={100}
                      value={job?.progress ?? 0}
                    />
                    {pollError && (
                      <p className="text-muted-foreground">{pollError}</p>
                    )}
                  </>
                ) : job?.status === "completed" ? (
                  <p>Your video is ready.</p>
                ) : (
                  <p className="text-destructive">
                    {job?.errorMessage ||
                      "Video generation ended before completion."}
                  </p>
                )}
              </div>
              <DialogFooter>
                {jobId ? (
                  <Button variant="outline" onClick={() => setOpen(false)}>
                    Close
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => setJob(undefined)}>
                    Create another video
                  </Button>
                )}
                {job?.outputItemId && (
                  <Button asChild>
                    <Link
                      href={`/library/${encodeURIComponent(job.outputItemId)}`}
                    >
                      Open video
                    </Link>
                  </Button>
                )}
              </DialogFooter>
            </div>
          ) : catalogError ? (
            <p className="px-6 py-4 text-sm text-destructive" role="alert">
              {catalogError}
            </p>
          ) : !models ? (
            <p
              className="px-6 py-4 text-sm text-muted-foreground"
              role="status"
            >
              Loading Seedance models…
            </p>
          ) : !model ? (
            <p className="px-6 py-4 text-sm text-muted-foreground">
              Seedance is unavailable in this environment.
            </p>
          ) : (
            <form onSubmit={submit} className="flex min-h-0 flex-col">
              <div className="min-h-0 overflow-y-auto px-6 py-4">
                <fieldset disabled={busy} className="min-w-0 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="seedance-model">Model</Label>
                    <select
                      id="seedance-model"
                      className={selectClass}
                      value={modelKey}
                      onChange={(event) => {
                        const next = models.find(
                          (entry) => entry.modelKey === event.target.value,
                        )!;
                        setModelKey(next.modelKey);
                        setSettings({});
                        setReferences((items) =>
                          items
                            .filter((item) =>
                              next.inputKinds.some(
                                (kind) => kind === item.kind,
                              ),
                            )
                            .slice(0, next.maxInputs),
                        );
                      }}
                    >
                      {models.map((entry) => (
                        <option key={entry.modelKey} value={entry.modelKey}>
                          {entry.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="seedance-prompt">Prompt</Label>
                    <Textarea
                      id="seedance-prompt"
                      value={prompt}
                      onChange={(event) => setPrompt(event.target.value)}
                      required
                      maxLength={40000}
                      rows={3}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {model.settings.map((field) => {
                      const useAdaptive =
                        field.key === "aspectRatio" && adaptiveFrameRatio;
                      const value = useAdaptive
                        ? "adaptive"
                        : (settings[field.key] ?? field.default);
                      const showHelp =
                        field.help &&
                        (field.key !== "aspectRatio" || useAdaptive) &&
                        (field.key !== "resolution" ||
                          value === "1080p" ||
                          value === "4k");
                      const update = (next: string | boolean) =>
                        setSettings((current) => ({
                          ...current,
                          [field.key]: next,
                        }));
                      const id = `seedance-setting-${field.key}`;
                      if (field.type === "boolean")
                        return (
                          <label
                            key={field.key}
                            className="flex items-center gap-2 self-start text-sm"
                          >
                            <input
                              type="checkbox"
                              checked={value === true}
                              onChange={(event) => update(event.target.checked)}
                            />
                            {field.label}
                          </label>
                        );
                      return (
                        <div
                          className={
                            field.key === "referenceMode"
                              ? "col-span-2 space-y-1.5 sm:col-span-1"
                              : "space-y-1.5"
                          }
                          key={field.key}
                        >
                          <Label htmlFor={id}>{field.label}</Label>
                          <select
                            id={id}
                            className={selectClass}
                            disabled={useAdaptive}
                            value={String(value ?? "")}
                            onChange={(event) => update(event.target.value)}
                            aria-describedby={
                              showHelp ? `${id}-help` : undefined
                            }
                          >
                            {field.options?.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                          {showHelp && (
                            <p
                              id={`${id}-help`}
                              className="text-xs text-muted-foreground"
                            >
                              {field.help}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="space-y-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setPickerOpen(true)}
                      disabled={maximumReferences <= 0}
                    >
                      Add Library references
                    </Button>
                    {references.length > 0 && (
                      <>
                        <ul
                          className="max-h-24 space-y-1 overflow-y-auto text-sm"
                          aria-label="Selected references"
                        >
                          {references.map((item, index) => (
                            <li
                              key={item.itemId}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate">
                                {index + 1}. {item.name}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 shrink-0"
                                aria-label={`Remove ${item.name}`}
                                onClick={() =>
                                  setReferences((current) =>
                                    current.filter(
                                      (entry) => entry.itemId !== item.itemId,
                                    ),
                                  )
                                }
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </li>
                          ))}
                        </ul>
                        <p className="text-xs text-muted-foreground">
                          Selected files are shared with BytePlus for this
                          generation.
                        </p>
                      </>
                    )}
                  </div>
                </fieldset>
              </div>
              <div className="shrink-0 space-y-2 border-t border-border px-6 py-4">
                {error && (
                  <p className="text-sm text-destructive" role="alert">
                    {error}
                  </p>
                )}
                <DialogFooter className="flex-row items-center gap-3 sm:space-x-0">
                  {confirmedQuote && (
                    <p
                      className="mr-auto text-sm text-muted-foreground"
                      role="status"
                    >
                      <span className="block font-medium text-foreground">
                        {formatCreditsExact(
                          confirmedQuote.value.estimatedCredits,
                        )}{" "}
                        credits estimated
                      </span>
                      Final charge depends on usage.
                    </p>
                  )}
                  <Button
                    className="ml-auto shrink-0"
                    type="submit"
                    disabled={busy || !prompt.trim()}
                  >
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {confirmedQuote ? "Generate video" : "Get credit estimate"}
                  </Button>
                </DialogFooter>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <LibraryPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        attachedFileIds={references.map((item) => item.itemId)}
        onAdd={(items) => setReferences((current) => [...current, ...items])}
        allowedKinds={model?.inputKinds}
        maxSelection={maximumReferences}
      />
    </>
  );
}
