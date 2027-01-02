"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, History, X } from "lucide-react";

type Source = { id: string; name: string; enabled: boolean };

export function ChatSources({ agentId, dismiss }: { agentId: string; dismiss?: () => void }) {
  const [open, setOpen] = useState(!!dismiss);
  const [items, setItems] = useState<Source[]>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/chat-sources`;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setItems(undefined);
    setError("");
    void fetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async res => {
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.agents) || !data.agents.some((a: Source) => a.id === agentId)) throw new Error();
      if (!controller.signal.aborted) setItems(data.agents);
    }).catch(() => { if (!controller.signal.aborted) setError("Couldn’t load your choices. Reopen to try again."); });
    return () => controller.abort();
  }, [open, endpoint, agentId]);
  const close = () => dismiss ? dismiss() : setOpen(false);
  async function save() {
    if (!items || saving) return;
    setSaving(true);
    setError("");
    const sources = items.filter(row => row.enabled).map(row => row.id);
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sources }),
      });
      if (!response.ok) throw new Error();
      setSaved(sources.length ? "Past chat access updated" : "Past chat access off");
      close();
    } catch { setError("Couldn’t save. Your previous choices are still in use."); }
    finally { setSaving(false); }
  }
  if (!open) return <button type="button" aria-expanded={false} onClick={() => setOpen(true)}
    className="not-prose my-2 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-muted">
    {saved ? <Check className="size-4" /> : <History className="size-4" />}{saved || "Choose past chats"}<ChevronDown className="size-4" />
  </button>;
  return <section aria-label="Past chat access" className="not-prose my-2 w-full max-w-md space-y-2 rounded-xl border border-border bg-background p-3 text-left text-sm text-foreground shadow-sm">
    <div className="flex items-center gap-2">
      <History className="size-4" /><span className="flex-1 font-medium">Past chat access</span>
      <button type="button" aria-label="Close past chat settings" disabled={saving} className="rounded p-1 hover:bg-muted" onClick={close}><X className="size-4" /></button>
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">{items
      ? `Let ${items.find(a => a.id === agentId)?.name} read your earlier chats with the agents you select. Clear all to turn this off. This chat always stays in context.`
      : !error && "Loading your agents…"}</p>
    {items && <div className="max-h-[min(13rem,26dvh)] overflow-y-auto overscroll-contain">
      {items.map(row => <label key={row.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-2 hover:bg-muted">
        <input type="checkbox" className="size-4 shrink-0 accent-foreground" disabled={saving} checked={row.enabled}
          onChange={e => setItems(items.map(a => a.id === row.id ? { ...a, enabled: e.target.checked } : a))} />
        <span className="min-w-0 truncate">{row.name}</span>
        {agentId === row.id && <span className="shrink-0 text-xs text-muted-foreground">This agent</span>}
      </label>)}
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {items && <div className="flex items-center justify-between gap-3 pt-1">
      <button type="button" className="px-1 text-xs text-muted-foreground hover:text-foreground" disabled={saving} onClick={() => setItems(items.map(a => ({...a, enabled: false})))}>Clear all</button>
      <button type="button" className="rounded-full bg-foreground px-3 py-2 text-xs font-medium text-background disabled:opacity-50" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save choices"}</button>
    </div>}
  </section>;
}
