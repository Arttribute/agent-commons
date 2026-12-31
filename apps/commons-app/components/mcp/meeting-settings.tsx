"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import { MeetingPresenter } from "./meeting-presenter";
import { AgentMcpSection } from "./agent-mcp-section";
import { defaultPresence, MeetingPresence, MeetingLimit, type MeetingPreview } from "./meeting-presence";

const defaults = { ...defaultPresence, inviteOnCreate: false };

export function MeetingSettings(props: { agentId: string; template?: ToolCatalogItem }) {
  return <Settings key={props.agentId} {...props} />;
}

function Settings({ agentId, template }: { agentId: string; template?: ToolCatalogItem }) {
  const path = `/api/connected-apps/meeting-preferences/${encodeURIComponent(agentId)}`;
  const [meeting, setMeeting] = useState<MeetingPreview>();
  const [connection, setConnection] = useState(template);
  const [value, setValue] = useState(defaults);
  const [state, setState] = useState<"loading" | "ready" | "changed" | "saving" | "saved" | "error">("loading");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, cache: "no-store" } as const;
    setState("loading");
    if (!template) {
      void fetch("/api/tools/catalog", options).then(r => r.ok ? r.json() : null).then(data => {
        if (!controller.signal.aborted) setConnection(data?.items?.find((item: ToolCatalogItem) => item.id === "meeting:recall"));
      }).catch(() => {});
    }
    void fetch(path, options).then(r => r.ok ? r.json() : null).then(data => {
      if (controller.signal.aborted) return;
      if (data?.meeting?.agentId !== agentId || data.meeting.provider !== "recall") throw new Error();
      setMeeting(data.meeting);
      setValue(data.preferences ?? defaults);
      setState("ready");
    }).catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, [agentId, path, template, retry]);

  function change(next: typeof defaults) {
    setValue(next);
    setState("changed");
  }

  async function save(reset = false) {
    if (state === "saving") return;
    setState("saving");
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reset ? { reset: true } : value),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!("preferences" in data)) throw new Error();
      setValue(data.preferences ?? defaults);
      setState("saved");
    } catch { setState("error"); }
  }

  const saving = state === "saving";
  if (state === "loading") return <p role="status" className="py-2 text-xs text-muted-foreground">Loading preferences…</p>;
  if (!meeting) return <button type="button" className="text-sm underline" onClick={() => setRetry(n => n + 1)}>Couldn’t load preferences. Try again</button>;
  return (
    <div className="not-prose mx-auto w-full min-w-0 max-w-xl space-y-4 py-2 text-sm text-foreground">
      <details className="group rounded-xl border px-3 py-2.5">
        <summary className="cursor-pointer text-sm font-medium">Present a file or browser view</summary>
        <div className="mt-3"><MeetingPresenter agentId={agentId} /></div>
      </details>
      <MeetingLimit meeting={meeting} />
      <MeetingPresence meeting={meeting} value={value} disabled={saving} defaults
        onChange={next => change({ ...next, inviteOnCreate: value.inviteOnCreate })} />
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1" checked={value.inviteOnCreate} disabled={saving}
          onChange={e => change({ ...value, inviteOnCreate: e.target.checked })} />
        <span className="font-medium">Include this agent when I create an event
          <span className="mt-1 block text-xs font-normal leading-4 text-muted-foreground">
            When Google Calendar creation is available here, we’ll prepare an invitation for events over 10 minutes away. You confirm the link and consent each time.
          </span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={state !== "changed" && state !== "error"} onClick={() => void save()}>
          {saving && <Loader2 aria-hidden className="animate-spin" />}Save preferences
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => void save(true)}>Reset</Button>
        {state === "saved" && <span role="status" className="inline-flex items-center gap-1 text-xs"><Check aria-hidden className="size-4" />Saved</span>}
        {state === "error" && <span role="alert" className="text-xs text-destructive">Couldn’t save. Try again.</span>}
      </div>
      <div className="space-y-2 border-t pt-4">
        <h3 className="font-medium">Join now or schedule</h3>
        <p className="text-xs leading-4 text-muted-foreground">Use Recall.ai with Google Meet, Zoom or Teams. Under Join and transcribe, choose Present without me to schedule slides or let the agent use its own computer during the meeting.</p>
        {connection ? <AgentMcpSection agentId={agentId} template={connection} /> :
          <a className="text-xs underline" href={`/studio/agents/${encodeURIComponent(agentId)}?section=tools&app=meeting%3Arecall`}>Connect Recall.ai in Tools</a>}
      </div>
    </div>
  );
}
