'use client';

import { useEffect, useState } from "react";
import { privateResult } from "@/lib/tools/private-result";
import { Button } from "@/components/ui/button";

export function reviewIds(results: unknown[]) {
  const ids = new Set<string>();
  for (let value of results) {
    try {
      for (let i = 0; i < 5; i++) {
        if (typeof value === "string") value = JSON.parse(value);
        const row = value as Record<string, unknown>;
        if (!row || typeof row !== "object") break;
        const id = row.connectorReviewId;
        if (typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id)) ids.add(id);
        value = row.toolData ?? row.data ?? row.output;
      }
    } catch { /* Other tool output. */ }
  }
  return Array.from(ids).slice(0, 10);
}

type Preview = { id: string; title: string; account?: string; args: Record<string, unknown>; expiresAt: string };

export function ConnectorReview({ id }: { id: string }) {
  const [preview, setPreview] = useState<Preview>();
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<ReturnType<typeof privateResult>>();
  const [showDetails, setShowDetails] = useState(false);
  const [resolvedTitle, setResolvedTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/api/connected-apps/reviews/${id}`;
  useEffect(() => {
    const controller = new AbortController();
    setStatus("");
    setResolvedTitle("");
    setShowDetails(false);
    setResult(undefined);
    setPreview(undefined);
    void fetch(path, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (controller.signal.aborted || response.status === 404) return;
      if (!response.ok) throw new Error();
      const data: Preview = await response.json();
      if (data.id !== id || controller.signal.aborted) return;
      setPreview(data);
    }).catch(() => { if (!controller.signal.aborted) setStatus("Could not load the review. Reload chat to try again."); });
    return () => controller.abort();
  }, [id, path]);

  useEffect(() => {
    if (!preview || busy) return;
    const timer = setTimeout(() => {
      setPreview(undefined);
      setStatus("Review expired.");
    }, Math.max(0, Date.parse(preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview, busy]);

  async function decide(action: "approve" | "reject") {
    setBusy(true);
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      if (!response.ok) throw new Error();
      const outcome = await response.json();
      if (outcome.result != null) setResult(privateResult(preview?.title ?? "", outcome.result));
      setResolvedTitle(preview?.title ?? "");
      setStatus(action === "approve" ? "Action completed." : "Action declined.");
    } catch {
      setStatus("Could not confirm the result. Check the app before trying again.");
    } finally {
      setPreview(undefined);
      setBusy(false);
    }
  }

  if (status) return (
    <div className="not-prose my-2 min-w-0 text-sm text-foreground">
      <div role="status" className="rounded-lg border border-border bg-muted/50 px-3 py-2">
        {resolvedTitle && <div className="text-xs text-muted-foreground">{resolvedTitle}</div>}
        <div className="font-medium">{status}</div>
      </div>
      {result && (
        <details className="mt-1" onToggle={(event) => { if (!event.currentTarget.open) setShowDetails(false); }}>
          <summary className="cursor-pointer text-xs">View private result</summary>
          <div className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm text-foreground [overflow-wrap:anywhere]">
            {result.summary && !showDetails ? result.summary : result.details}
          </div>
          <div className="mt-2 flex gap-4 text-xs">
            {result.summary && (
              <button type="button" className="underline" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)}>
                {showDetails ? "Hide details" : "Show provider details"}
              </button>
            )}
            <button type="button" className="underline" onClick={() => setResult(undefined)}>Dismiss result</button>
          </div>
        </details>
      )}
    </div>
  );
  if (!preview) return null;
  return (
    <section className="not-prose my-3 min-w-0 space-y-3 rounded-xl border border-border bg-background p-4">
      <h3 className="text-sm font-medium">Review {preview.title}</h3>
      {preview.account && <p className="break-words text-xs text-muted-foreground">Using {preview.account}</p>}
      <dl className="max-h-72 space-y-2 overflow-y-auto overscroll-contain rounded-lg bg-muted p-3 text-sm">
        {Object.entries(preview.args).map(([key, value]) => (
          <div key={key}>
            <dt className="break-all text-xs text-muted-foreground">{key}</dt>
            <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{typeof value === "string" ? value : JSON.stringify(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} size="sm" onClick={() => void decide("approve")}>Approve once</Button>
        <Button disabled={busy} size="sm" variant="outline" onClick={() => void decide("reject")}>Decline</Button>
      </div>
    </section>
  );
}
