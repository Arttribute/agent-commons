"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, History, Loader2, Search, X } from "lucide-react";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { ArtifactIcon } from "@/components/artifacts/artifact-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { artifactTitle } from "@/lib/artifacts";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";

type Source = {
  id: string;
  name: string;
  enabled: boolean;
  avatar?: string | null;
  artifacts?: { name: string; kind: string; mimeType: string }[];
};

function useChatSources(agentId: string, open: boolean) {
  const [items, setItems] = useState<Source[]>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/chat-sources`;
  const changed = `commons:chat-sources:${agentId}`;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setItems(undefined);
    setError("");
    void fetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async res => {
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.agents) || !data.agents.some((a: Source) => a.id === agentId)) throw new Error();
      if (!controller.signal.aborted) setItems(data.agents);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t load your choices. Reopen to try again.");
    });
    // A permission card can also be open in the transcript.
    const sync = (event: Event) => {
      controller.abort();
      setItems((event as CustomEvent<Source[]>).detail);
      setError("");
    };
    window.addEventListener(changed, sync);
    return () => {
      controller.abort();
      window.removeEventListener(changed, sync);
    };
  }, [open, endpoint, agentId, changed]);

  async function save(next: Source[]) {
    if (saving || !items) return false;
    setSaving(true);
    setItems(next);
    const sources = next.filter(row => row.enabled).map(row => row.id);
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sources }),
      });
      if (!response.ok) throw new Error();
      const { agents } = await response.json();
      if (!Array.isArray(agents)) throw new Error();
      window.dispatchEvent(new CustomEvent(changed, { detail: agents }));
      return true;
    } catch {
      setItems(items);
      toast({ title: "Couldn’t save past chat access", description: "Reopen the settings to check your choices.", variant: "destructive" });
      return false;
    } finally { setSaving(false); }
  }
  const name = items?.find(a => a.id === agentId)?.name;
  const description = name ? `Let ${name} read your earlier chats with the agents you select.` : "";
  return { items, setItems, error, saving, save, description };
}

export function ChatSourcesDialog({ agentId, onClose }: { agentId: string; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const { items, setItems, error, saving, save, description } = useChatSources(agentId, true);
  const filter = query.trim().toLowerCase();
  const visible = items?.filter(item =>
    item.name.toLowerCase().includes(filter) ||
    item.artifacts?.some(file => file.name.toLowerCase().includes(filter)));
  const count = items?.filter(item => item.enabled).length ?? 0;

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent
        onOpenAutoFocus={event => {
          // Keep the list visible above the keyboard until the user asks to search.
          if (window.matchMedia("(pointer: coarse)").matches) event.preventDefault();
        }}
        className="flex max-h-[85dvh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-lg p-0 sm:max-w-xl"
      >
        <DialogHeader className="border-b border-border px-5 py-4 pr-12 text-left">
          <DialogTitle>Past chat access</DialogTitle>
          <DialogDescription>{description || "Choose whose earlier chats this agent can read."}</DialogDescription>
        </DialogHeader>
        <div className="border-b border-border p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} type="search" onChange={event => setQuery(event.target.value)}
              placeholder="Search agents or artifacts" aria-label="Search agents or recent artifacts" className="pl-9" />
          </div>
        </div>
        <div className="min-h-0 max-h-[min(26rem,52dvh)] overflow-y-auto overscroll-contain p-2">
          {error ? <p role="alert" className="p-6 text-center text-sm text-destructive">{error}</p>
            : !visible ? <p role="status" className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />Loading agents…
            </p>
            : !visible.length ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">No matching agents or artifacts.</p>
            : <ul className="space-y-1">
              {visible.map(item => (
                <li key={item.id}>
                  <button type="button" disabled={saving} aria-pressed={item.enabled}
                    onClick={() => setItems(items?.map(a => a.id === item.id ? { ...a, enabled: !a.enabled } : a))}
                    className={cn("flex w-full items-start gap-3 rounded-lg border px-3 py-3 text-left transition-colors focus-visible:outline-ring",
                      item.enabled ? "border-indigo-500/35 bg-indigo-500/[.07]" : "border-transparent hover:bg-muted/70")}>
                    <span aria-hidden="true" className="shrink-0">
                      <AgentAvatar agentId={item.id} name={item.name} src={item.avatar} size={38} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 truncate text-sm font-medium text-foreground" title={item.name}>{item.name}</span>
                        {item.id === agentId && <span className="shrink-0 text-xs text-muted-foreground">This agent</span>}
                      </span>
                      {item.artifacts?.length ? (
                        <span className="mt-1.5 block space-y-1">
                          <span className="sr-only">Recent artifacts</span>
                          {item.artifacts.map((file, index) =>
                            <span key={index} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <ArtifactIcon artifact={file} className="size-3.5 shrink-0" />
                              <span className="truncate" title={file.name}>{artifactTitle(file.name)}</span>
                            </span>)}
                        </span>
                      ) : <span className="block text-xs text-muted-foreground">No recent artifacts</span>}
                    </span>
                    <span aria-hidden="true" className={cn("flex size-5 shrink-0 items-center justify-center self-center rounded border",
                      item.enabled ? "border-indigo-600 bg-indigo-600 text-white" : "border-border bg-background")}>
                      {item.enabled && <Check className="size-3.5" />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>}
        </div>
        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:justify-between sm:space-x-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span aria-live="polite" className={count ? "sr-only sm:not-sr-only" : undefined}>{count ? `${count} selected` : "Access off"}</span>
            {count > 0 && <button type="button" disabled={saving} onClick={() => setItems(items?.map(a => ({ ...a, enabled: false })))}
              className="underline underline-offset-2 hover:text-foreground">Clear all</button>}
          </div>
          <div className="ml-auto flex gap-2">
            <Button type="button" className="px-2.5 text-xs sm:px-4 sm:text-sm" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="button" className="px-2.5 text-xs sm:px-4 sm:text-sm" disabled={saving || !items} onClick={async () => {
              if (items && await save(items)) onClose();
            }}>{saving ? "Saving…" : "Save choices"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Only a permission request issued by the current agent gets an inline card.
// Never grant access from model output or speech alone.
export function ChatSources({ agentId }: { agentId: string }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState("");
  const { items, setItems, error, saving, save, description } = useChatSources(agentId, open);
  if (!open) return <button type="button" aria-expanded={false} onClick={() => setOpen(true)}
    className="not-prose my-2 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-muted">
    {saved ? <Check className="size-4" /> : <History className="size-4" />}{saved || "Choose past chats"}<ChevronDown className="size-4" />
  </button>;
  return <section aria-label="Past chat access" className="not-prose my-2 w-full max-w-md space-y-2 rounded-xl border border-border bg-background p-3 text-left text-sm text-foreground shadow-sm">
    <div className="flex items-center gap-2">
      <History className="size-4" /><span className="flex-1 font-medium">Past chat access</span>
      <button type="button" aria-label="Close past chat settings" disabled={saving} className="rounded p-1 hover:bg-muted" onClick={() => setOpen(false)}><X className="size-4" /></button>
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">{description || (!error && "Loading your agents…")}</p>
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
      <button type="button" className="px-1 text-xs text-muted-foreground hover:text-foreground" disabled={saving} onClick={() => setOpen(false)}>Not now</button>
      <button type="button" className="rounded-full bg-foreground px-3 py-2 text-xs font-medium text-background disabled:opacity-50" disabled={saving}
        onClick={async () => {
          if (await save(items)) {
            setSaved(items.some(row => row.enabled) ? "Past chat access updated" : "Past chat access off");
            setOpen(false);
          }
        }}>{saving ? "Saving…" : "Save choices"}</button>
    </div>}
  </section>;
}
