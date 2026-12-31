"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Presentation, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MeetingHint } from "@/components/mcp/meeting-controls";

type Permission = { grantId: string; agentId: string; label: string; firstPage: number; lastPage: number; expiresAt?: string };
type Access = { supported: boolean; assets: Permission[] };

const field = "h-9 w-full min-w-0 rounded-lg border bg-background px-2 text-sm text-foreground";

export function MeetingAccess({ item, agents }: {
  item: { itemId: string; name: string; kind: string };
  agents: Array<{ agentId: string; name?: string | null }>;
}) {
  const url = "/api/connected-apps/meeting-assets/" + encodeURIComponent(item.itemId);
  const [agentId, pick] = useState("");
  const [scope, setScope] = useState("day");
  const [first, setFirst] = useState("1");
  const [last, setLast] = useState("100");
  const [range, setRange] = useState(false);
  const [name, setName] = useState(item.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 80));
  const [data, setData] = useState<Access>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void fetch(url, { signal: abort.signal, cache: "no-store" }).then(r => {
      if (!r.ok) throw Error();
      return r.json();
    }).then(d => { if (!abort.signal.aborted) setData(d); }).catch(() => {
      if (!abort.signal.aborted) setError(true);
    });
    return () => abort.abort();
  }, [url]);

  async function change(body: object) {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw Error();
      setData(await res.json());
      pick("");
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  const allowed = data?.assets ?? [];
  const valid = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,79}$/u.test(name.trim()) &&
    (!range || (Number.isInteger(+first) && Number.isInteger(+last) && +first >= 1 && +first <= +last && +last <= 100));
  if (error && !data) return <p className="text-xs text-muted-foreground">Meeting access unavailable. Only the owner can grant it.</p>;
  if (!data || (!data.supported && !allowed.length)) return null;
  return <div className="space-y-3 border-t pt-3 text-sm">
    <div className="flex items-center gap-2 font-medium">
      <Presentation className="size-4" aria-hidden />Present in meetings
      <MeetingHint label="About meeting access">Only this version can appear. A confirmed host in an approved call can ask the agent to show it to everyone. This gives no general file access.</MeetingHint>
    </div>
    {allowed.map(a => <div key={a.grantId} className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="truncate">{agents.find(agent => agent.agentId === a.agentId)?.name || "Agent"} · {a.label}</p>
        <p className="text-xs text-muted-foreground">
          {item.kind !== "image" && (a.firstPage === 1 && a.lastPage === 100 ? "All pages · " : `Pages ${a.firstPage}–${a.lastPage} · `)}
          {a.expiresAt ? `Until ${new Date(a.expiresAt).toLocaleString()}` : "Until revoked"}
        </p>
      </div>
      <button type="button" disabled={busy} aria-label={"Revoke presentation access for " + a.label}
        className="grid size-8 place-items-center rounded-lg hover:bg-muted" onClick={() => change({ action: "revoke", grantId: a.grantId })}>
        <X className="size-4" />
      </button>
    </div>)}
    {data.supported && <select aria-label="Presenting agent" disabled={busy} className={field} value={agentId} onChange={e => {
      pick(e.target.value); setError(false); setScope("day"); setRange(false); setFirst("1"); setLast("100");
    }}>
      <option value="">Choose an agent…</option>
      {agents.filter(a => !allowed.some(p => p.agentId === a.agentId)).map(a => <option key={a.agentId} value={a.agentId}>{a.name || a.agentId}</option>)}
    </select>}
    {agentId && <fieldset disabled={busy} className="min-w-0 space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] gap-2">
        <label className="space-y-1 text-xs">Spoken name
          <input className={field} value={name} maxLength={80} onChange={e => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs">Access
          <select aria-label="Duration of access" className={field} value={scope} onChange={e => setScope(e.target.value)}>
            <option value="hour">1 hour</option><option value="day">24 hours</option><option value="always">Until revoked</option>
          </select>
        </label>
      </div>
      {item.kind !== "image" && <div className="flex flex-wrap items-center gap-2 text-xs">
        <button className="inline-flex items-center gap-1 font-medium" type="button" onClick={() => setRange(!range)} aria-expanded={range}>
          {range ? "Page range" : "All pages (up to 100)"}<ChevronDown className="size-3" />
        </button>
        {range && <>
          <input type="number" min={1} max={100} value={first} onChange={e => setFirst(e.target.value)} aria-label="First page" className={field + " max-w-16"} />
          <span>to</span>
          <input type="number" min={1} max={100} value={last} onChange={e => setLast(e.target.value)} aria-label="Last page" className={field + " max-w-16"} />
        </>}
        <MeetingHint label="About page ranges">Use presentation page numbers. Excel pages show up to five visible columns and eight data rows with headings. Only allow content safe for everyone in the meeting.</MeetingHint>
      </div>}
      {!valid && <p role="alert" className="text-xs">Choose a name with letters or numbers and a valid range from 1 to 100.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Visible to everyone in approved calls</span>
        <Button type="button" size="sm" disabled={!valid || busy} onClick={() => change({ action: "allow", agentId, duration: scope,
          label: name.trim(), ...(range && { firstPage: +first, lastPage: +last }) })}>Allow presenting</Button>
      </div>
    </fieldset>}
    {error && <p role="alert" className="text-xs text-destructive">Couldn’t update access. Check the file and agent owner.</p>}
  </div>;
}
