"use client";

import { useEffect, useState } from "react";
import { MeetingHint, MeetingSwitch, MeetingTip, MeetingLabel } from "./meeting-controls";
import { CalendarClock, Check, ChevronDown, LibraryBig, Loader2, Plug, Presentation, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import { DirectMeetingSection } from "./direct-meetings";
import { GoogleMeetSection } from "./google-meet";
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
  const [assets, setAssets] = useState<{ grantId: string; label: string; firstPage: number; lastPage: number }[]>();
  const [recallCheck, setRecallCheck] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("recall")) return;
    setRecallCheck(url.searchParams.get("recall") === "check");
    url.searchParams.delete("recall");
    window.history.replaceState(window.history.state, "", url);
  }, []);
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

  useEffect(() => {
    if (!meeting?.library || !value.library) return;
    const controller = new AbortController();
    const refresh = () => {
      void fetch("/api/connected-apps/meeting-library/" + encodeURIComponent(agentId), { cache: "no-store", signal: controller.signal })
        .then(r => r.ok ? r.json() : null).then(data => { if (!controller.signal.aborted) setAssets(data?.assets); })
        .catch(() => { if (!controller.signal.aborted) setAssets(undefined); });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); };
  }, [agentId, meeting?.library, value.library]);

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

  const invitationHeading = <h3 className="flex items-center gap-2 font-medium"><Video className="size-4" aria-hidden />Join or schedule
    <MeetingHint label="About meeting invitations">Connect Recall.ai for Google Meet, Zoom and Teams. Approve each invitation after obtaining participant consent.</MeetingHint>
  </h3>;
  const saving = state === "saving";
  if (state === "loading") return <p role="status" className="py-2 text-xs text-muted-foreground">Loading preferences…</p>;
  if (!meeting) return <button type="button" className="text-sm underline" onClick={() => setRetry(n => n + 1)}>Couldn’t load preferences. Try again</button>;
  return (
    <div className="not-prose mx-auto w-full min-w-0 max-w-xl space-y-3 py-2 text-sm text-foreground">
      <MeetingLimit meeting={meeting} />
      {recallCheck && <p role="alert" className="text-xs">Recall setup wasn’t confirmed. Check your connection and revoke any unused Agent Commons key in Recall before retrying.</p>}
      <MeetingPresence meeting={meeting} value={value} disabled={saving} defaults
        onChange={next => change({ ...next, inviteOnCreate: value.inviteOnCreate })} />
      <div className="divide-y border-y">
        <div className="flex items-center gap-3 py-1">
          <CalendarClock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <div className="flex-1">
            <MeetingSwitch title="Invite when I create events" checked={value.inviteOnCreate} disabled={saving}
              hint="When Calendar creation is available, prepare a separate invitation for new events created here over 10 minutes ahead. You review each call."
              onChange={inviteOnCreate => change({ ...value, inviteOnCreate })} />
          </div>
        </div>
        {meeting.library && <div className="flex items-start gap-3 py-1">
          <LibraryBig aria-hidden className="mt-3 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <MeetingSwitch title="Present from Library" checked={!!value.library} disabled={saving}
              hint="The confirmed host can request allowed files by name. Set permissions on each file under Library → Manage access. No slide queue needed."
              onChange={library => change({ ...value, library })} />
            {value.library && <div className="space-y-1 pb-2 text-xs text-muted-foreground">
              {assets?.slice(0, 4).map(asset => <div key={asset.grantId} className="flex items-center justify-between gap-2">
                <span className="truncate">{asset.label}</span>
                {(asset.firstPage > 1 || asset.lastPage < 100) && <span className="shrink-0">{asset.firstPage}–{asset.lastPage}</span>}
              </div>)}
              <a href="/library" target="_blank" rel="noreferrer" className="inline-block py-1 font-medium text-foreground underline underline-offset-2">
                {assets?.length ? `Manage access (${assets.length})` : "Allow files in Library"}
              </a>
            </div>}
          </div>
        </div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={state !== "changed" && state !== "error"} onClick={() => void save()}>
          {saving && <Loader2 aria-hidden className="animate-spin" />}Save preferences
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => void save(true)}>Reset</Button>
        {state === "saved" && <span role="status" className="inline-flex items-center gap-1 text-xs"><Check aria-hidden className="size-4" />Saved</span>}
        {state === "error" && <span role="alert" className="text-xs text-destructive">Couldn’t save. Try again.</span>}
      </div>
      <div className="border-t pt-2">
        {connection ? <AgentMcpSection agentId={agentId} template={connection} heading={invitationHeading} /> :
          <div className="flex items-center justify-between gap-2 [container-type:inline-size]">
            {invitationHeading}
            <MeetingTip label="Connect Recall.ai in Tools">
              <a aria-label="Connect Recall.ai in Tools" className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs hover:bg-muted"
                href={`/studio/agents/${encodeURIComponent(agentId)}?section=tools&app=meeting%3Arecall`}>
                <Plug aria-hidden className="size-4" /><MeetingLabel>Connect Recall.ai</MeetingLabel>
              </a>
            </MeetingTip>
          </div>}
      </div>
      <GoogleMeetSection />
      <DirectMeetingSection />
      <details className="group border-t pt-2">
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm">
          <Presentation className="size-4" aria-hidden />Present a file or browser view
          <ChevronDown className="ml-auto size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
        </summary>
        <div className="mt-2"><MeetingPresenter agentId={agentId} /></div>
      </details>
    </div>
  );
}
