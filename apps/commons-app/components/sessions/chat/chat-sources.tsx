"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, History, Loader2, X } from "lucide-react";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/hooks/use-toast";

type Source = { id: string; name: string; enabled: boolean };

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

// Radix mounts these choices only while the submenu is open. Like Knowledge,
// each check takes effect immediately and leaves the menu open for the next.
function SourceChoices({ agentId }: { agentId: string }) {
  const { items, error, saving, save, description } = useChatSources(agentId, true);
  return <>
    <DropdownMenuLabel>
      <span className="flex items-center justify-between gap-2">Past chat access
        {saving && <Loader2 aria-label="Saving" className="size-3.5 animate-spin" />}
      </span>
      <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">
        {error || description || "Loading your agents…"}
      </span>
    </DropdownMenuLabel>
    {items && <>
      <DropdownMenuSeparator />
      <div className="max-h-[min(16rem,36dvh)] overflow-y-auto overscroll-contain">
        {items.map(row => <DropdownMenuCheckboxItem key={row.id} checked={row.enabled}
          aria-disabled={saving} onSelect={event => event.preventDefault()}
          onCheckedChange={checked => void save(items.map(a => a.id === row.id ? { ...a, enabled: checked === true } : a))}>
          <span className="min-w-0 truncate">{row.name}</span>
          {row.id === agentId && <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">This agent</span>}
        </DropdownMenuCheckboxItem>)}
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem className="pl-8 text-xs text-muted-foreground" disabled={saving || !items.some(row => row.enabled)}
        onSelect={event => {
          event.preventDefault();
          void save(items.map(row => ({ ...row, enabled: false })));
        }}>Turn off past chat access</DropdownMenuItem>
    </>}
  </>;
}

export function CompactSourceChoices({ agentId, back }: { agentId: string; back: () => void }) {
  return <>
    <DropdownMenuItem onSelect={event => { event.preventDefault(); back(); }}>
      <ChevronLeft className="size-4" />Back
    </DropdownMenuItem>
    <DropdownMenuSeparator />
    <SourceChoices agentId={agentId} />
  </>;
}

export function ChatSourcesMenu({ agentId, enter }: { agentId: string; enter: () => void }) {
  // The menu may be centered or docked to either edge. A nested flyout
  // needs a full menu width on at least one side.
  const [compact, setCompact] = useState(true);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 56rem)");
    const resize = () => setCompact(!media.matches);
    resize();
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  if (compact) return <DropdownMenuItem onSelect={event => { event.preventDefault(); enter(); }}>
    <History className="mr-2 size-4" />Past chat access<ChevronRight className="ml-auto size-4" />
  </DropdownMenuItem>;
  return <DropdownMenuSub>
    <DropdownMenuSubTrigger><History className="mr-2 size-4" />Past chat access</DropdownMenuSubTrigger>
    <DropdownMenuSubContent collisionPadding={8} className="w-72 max-w-[calc(100vw-1rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto">
      <SourceChoices agentId={agentId} />
    </DropdownMenuSubContent>
  </DropdownMenuSub>;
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
