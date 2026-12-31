"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { providerProfiles, signInProvider, validHandoff, type ProviderName } from "@/lib/tools/provider-sign-in";
import { PrivateInput, type PrivateHandle } from "@/components/ui/private-input";
import { MeetingHint } from "./meeting-controls";
import { Button } from "@/components/ui/button";
import { ArrowUpRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { McpServerTemplate } from "@/lib/tools/catalog";
import type { CreateMcpServerRequest } from "@/types/mcp";

type Props = {
  agentId: string;
  checkExisting?: boolean;
  template: McpServerTemplate;
  disabled?: boolean;
  children: (ready: boolean, takeConfig: () => CreateMcpServerRequest["connectionConfig"] | undefined) => ReactNode;
};

export function PresetAccess(props: Props) {
  if (props.template.meetingProvider === "recall") return props.agentId ? <RecallAccess key={props.agentId} {...props} /> : null;
  const provider = signInProvider(props.template);
  if (provider) return <SignInAccess {...props} key={provider + props.agentId} provider={provider} />;
  return <ManualAccess {...props} />;
}

function SignInAccess(props: Props & { provider: ProviderName }) {
  const { provider, agentId, disabled, checkExisting } = props;
  const profile = providerProfiles[provider];
  const [step, setStep] = useState<"idle" | "checking" | "opening" | "failed" | "existing" | "cancelled">(
    checkExisting && agentId ? "checking" : "idle");
  const [advanced, setAdvanced] = useState(false);
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!checkExisting && q.get("app") === profile.app) {
      if (q.get("connection") === "check") setStep("failed");
      if (q.get("connection") === "cancelled") setStep("cancelled");
    }
    const check = new AbortController();
    if (checkExisting && agentId) {
      void fetch("/api/mcp/servers?ownerType=agent&ownerId=" + encodeURIComponent(agentId), { signal: check.signal, cache: "no-store" })
        .then(res => res.ok ? res.json() : null).then(data => {
          if (check.signal.aborted) return;
          const exists = data?.servers?.some((s: { presetId?: string }) => s.presetId === profile.app);
          setStep(exists ? "existing" : "idle");
        }).catch(() => { if (!check.signal.aborted) setStep("idle"); });
    }
    return () => { check.abort(); attempt.current?.abort(); };
  }, [agentId, checkExisting, profile.app]);

  async function authorize() {
    if (attempt.current || !agentId || disabled) return;
    const controller = new AbortController();
    attempt.current = controller;
    setStep("opening");
    try {
      const res = await fetch("/api/connections/" + provider + "/start", {
        method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId }), cache: "no-store",
      });
      if (!res.ok) throw Error();
      const { authorizationUrl } = await res.json();
      if (!validHandoff(provider, window.location.origin, authorizationUrl)) throw Error();
      if (!controller.signal.aborted) window.location.assign(authorizationUrl);
    } catch {
      attempt.current = null;
      if (!controller.signal.aborted) setStep("failed");
    }
  }

  if (step === "existing") return <a className="inline-block text-sm underline underline-offset-2"
    href={"/studio/agents/" + encodeURIComponent(agentId) + "?section=tools&app=" + encodeURIComponent(profile.app)}>
    Manage {profile.name} access
  </a>;
  const busy = !!disabled || !agentId || step === "opening" || step === "checking";
  return <div className="space-y-2">
    <div className="flex items-center gap-1">
      <Button type="button" size="sm" disabled={busy} className="h-9 gap-1.5 whitespace-nowrap rounded-lg"
        onClick={() => void authorize()}>
        {step === "opening" ? "Connecting…" : "Connect " + profile.name}<ArrowUpRight className="size-3.5" aria-hidden />
      </Button>
      <MeetingHint label={"About " + profile.name + " access"}>
        {provider === "linear" ? "Read issues, projects and teams. No changes." :
         provider === "higgsfield" ? "Read available media and model information. Generation requires advanced setup and cost approval." :
         provider === "fireflies" ? "Read existing meetings and transcripts. Inviting a notetaker requires advanced setup." :
         "Search your meetings and read available notes or transcripts."} You approve each use. Results open privately.
      </MeetingHint>
    </div>
    {step === "failed" && <p role="alert" className="text-xs text-destructive">Couldn’t confirm access. Check your plan and permissions, or use advanced setup.</p>}
    {step === "cancelled" && <p role="status" className="text-xs text-muted-foreground">Sign-in cancelled.</p>}
    <details onToggle={e => setAdvanced(e.currentTarget.open)}>
      <summary className="w-fit cursor-pointer py-1 text-xs text-muted-foreground">Advanced setup</summary>
      {advanced && <div className="pt-2"><ManualAccess {...props} disabled={busy} /></div>}
    </details>
  </div>;
}

type Source = { sourceServerId: string; agentName: string; region: string; spokenControls: boolean };

function RecallAccess(props: Props) {
  const { agentId, disabled, children, checkExisting } = props;
  const [existing, setExisting] = useState(false);
  const [sources, setSources] = useState<Source[]>();
  const [selected, setSelected] = useState("");
  const [region, setRegion] = useState("us-west-2");
  const [step, setStep] = useState<"ready" | "opening" | "error">("ready");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const get = (path: string) => fetch(path, { cache: "no-store", signal: abort.signal }).then(r => r.ok ? r.json() : null);
    const id = encodeURIComponent(agentId);
    void Promise.all([
      get("/api/connected-apps/meeting-preferences/" + id),
      checkExisting ? get("/api/mcp/servers?ownerType=agent&ownerId=" + id) : { servers: [] },
    ]).then(([data, list]) => {
      if (abort.signal.aborted) return;
      if (data?.meeting?.agentId !== agentId || !Array.isArray(list?.servers)) throw Error();
      setExisting(list.servers.some((server: { presetId?: string }) => server.presetId === "meeting:recall"));
      setSources(data.connections ?? []);
      setSelected(data.connections?.[0]?.sourceServerId ?? "");
    }).catch(() => { if (!abort.signal.aborted) setStep("error"); });
    return () => abort.abort();
  }, [agentId, retry, checkExisting]);

  async function authorize() {
    setStep("opening");
    try {
      const result = await fetch("/api/meetings/recall", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, region, createKey: true }),
      });
      if (!result.ok) throw Error();
      const { authorizationUrl } = await result.json();
      if (new URL(authorizationUrl).origin !== "https://" + region + ".recall.ai") throw Error();
      window.location.assign(authorizationUrl);
    } catch { setStep("error"); }
  }

  const busy = disabled || step === "opening";
  const style = "h-9 w-full min-w-0 max-w-full truncate rounded-lg border bg-background px-2 text-sm";
  if (!sources) return step === "error" ?
    <Button type="button" variant="ghost" size="sm" onClick={() => { setStep("ready"); setRetry(n => n + 1); }}>Retry loading accounts</Button> :
    <span role="status" className="text-xs text-muted-foreground">Checking your accounts…</span>;
  if (existing) return <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
    This agent already has a Recall connection.
    <Button size="sm" variant="outline" asChild>
      <a href={`/studio/agents/${encodeURIComponent(agentId)}?section=meetings`}>Open Meetings</a>
    </Button>
  </div>;
  const source = sources.find(s => s.sourceServerId === selected);
  return <div className="min-w-0 space-y-2 text-xs">
    {sources.length > 0 && <select className={style} aria-label="Recall account" disabled={busy}
      value={selected} onChange={e => setSelected(e.target.value)}>
      {sources.map(s => <option key={s.sourceServerId} value={s.sourceServerId}>Use {s.agentName}’s connection · {s.region}</option>)}
      <option value="">Connect another workspace</option>
    </select>}
    {source ? <>
      <div className="flex items-center gap-1 text-muted-foreground">
        Same Recall billing, separate approvals.
        <MeetingHint label="About reusing a connection">Disconnecting the original agent stops new requests for both. Calls and permissions stay separate.
          {source.spokenControls ? " Spoken controls are available." : " Spoken controls need a verification secret."}</MeetingHint>
      </div>
      {children(!busy, () => ({ provider: "recall", sourceServerId: source.sourceServerId }))}
    </> : <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void authorize()}>
          {step === "opening" ? "Opening Recall…" : "Continue with Recall"}<ArrowUpRight aria-hidden className="size-4" />
        </Button>
        <select className="h-9 rounded-lg bg-transparent px-1 text-muted-foreground" aria-label="Workspace region" disabled={busy}
          value={region} onChange={e => setRegion(e.target.value)}>
          <option value="us-west-2">US West</option><option value="us-east-1">US East</option>
          <option value="eu-central-1">Europe</option><option value="ap-northeast-1">Japan</option>
        </select>
      </div>
      <div className="flex items-center gap-1 text-muted-foreground">
        Creates a private key. Recall bills your workspace.
        <MeetingHint label="About Recall sign-in">Choose your workspace region. After approval, we create an API key and read your webhook verification secret for spoken controls. Both are encrypted. Revoke the key in Recall.</MeetingHint>
      </div>
      {step === "error" && <p role="alert">Couldn’t start sign-in. Check this agent’s connections on the Agent Commons website.</p>}
      <details>
        <summary className="cursor-pointer py-1 text-muted-foreground">Use an existing API key</summary>
        <div className="space-y-2 pt-1"><ManualAccess {...props} disabled={busy} /></div>
      </details>
    </>}
  </div>;
}

function ManualAccess({ template, disabled, children }: Props) {
  const id = useId();
  const verification = useRef<PrivateHandle>(null);
  const [secretError, setSecretError] = useState(false);
  const field = useRef<PrivateHandle>(null);
  const [entered, setEntered] = useState(false);
  const [label, setLabel] = useState("");
  const [invalid, setInvalid] = useState(false);
  const keyIdField = useRef<PrivateHandle>(null);
  const [hasId, setHasId] = useState(false);
  const higgsfield = template.connectionType === "higgsfield-api";
  const [region, setRegion] = useState("");
  const provider = template.connectionType === "meeting-api" ? template.meetingProvider : undefined;
  const channel = template.connectionType === "channel-webhook";
  const discord = template.credential === "discord";
  const urls = discord
    ? /^https:\/\/discord\.com\/api\/webhooks\/\d{16,22}\/[a-zA-Z0-9_-]{32,180}$/
    : /^https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,24}\/B[A-Z0-9]{6,24}\/[a-zA-Z0-9_-]{16,120}$/;
  const linear = template.credential === "linear" && template.url === "https://mcp.linear.app/mcp";
  const ready = !disabled && !secretError && (higgsfield ? hasId && entered : provider ? entered && (provider !== "recall" || !!region) : channel ? entered && /^[\w-]{1,36}$/.test(label) : linear ? entered : !template.credential);

  function takeConfig() {
    if (!ready) return;
    if (higgsfield) {
      const keyId = keyIdField.current?.value.trim();
      const keySecret = field.current?.value.trim();
      if (!keyId || !keySecret) return;
      if (keyIdField.current) keyIdField.current.clear();
      if (field.current) field.current.clear();
      setHasId(false);
      setEntered(false);
      return { keyId, keySecret };
    }
    if (channel) {
      const url = field.current?.value.trim();
      if (!url || !urls.test(url)) return;
      if (field.current) field.current.clear();
      setEntered(false);
      setLabel("");
      return { url, channelLabel: label };
    }
    if (!linear && !provider) return { url: template.url };
    const apiKey = field.current?.value.trim();
    if (!apiKey || /\s/.test(apiKey)) return;
    if (field.current) field.current.clear();
    setEntered(false);
    if (provider) {
      const verificationSecret = verification.current?.value.trim();
      verification.current?.clear();
      return { provider, apiKey, ...(provider === "recall" && { region, ...(verificationSecret && { verificationSecret }) }) };
    }
    return { url: template.url, apiKey };
  }

  return (
    <>
      {higgsfield && (
        <div className="space-y-2">
          <p className="text-xs leading-5 text-muted-foreground">
            Create a dedicated key in the <a className="underline" href="https://console.higgsfield.ai" target="_blank" rel="noreferrer">Higgsfield Console</a>.
            {" "}API charges use a separate balance. Keep both values out of chat.
          </p>
          <label className="block text-sm font-medium">API key ID
            <PrivateInput ref={keyIdField} disabled={disabled} maxLength={512}
              className="mt-1" onPrivateChange={value => setHasId(/^[\x21-\x39\x3b-\x7e]{8,512}$/.test(value.trim()))} />
          </label>
          <label className="block text-sm font-medium">API key secret
            <PrivateInput ref={field} disabled={disabled} maxLength={512}
              className="mt-1" onPrivateChange={value => setEntered(/^[\x21-\x39\x3b-\x7e]{8,512}$/.test(value.trim()))} />
          </label>
          <p className="text-xs text-muted-foreground">Encrypted for this agent. Saving makes no request to Higgsfield.</p>
        </div>
      )}
      {provider && (
        <div className="space-y-2">
          {provider === "recall" && (
            <label className="block text-sm font-medium">
              Recall workspace region
              <select disabled={disabled} value={region} onChange={e => setRegion(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-2 font-normal">
                <option value="">Select the region for your key</option>
                {["us-east-1", "us-west-2", "eu-central-1", "ap-northeast-1"].map(v => <option key={v}>{v}</option>)}
              </select>
            </label>
          )}
          <label htmlFor={id} className="block text-sm font-medium">Provider API key</label>
          <PrivateInput id={id} ref={field}
            placeholder="Paste a dedicated key for this agent" disabled={disabled} maxLength={2048}
            onPrivateChange={value => setEntered(/^[\x21-\x7e]{8,2048}$/.test(value.trim()))} />
          {provider === "recall" && <details>
            <summary className="cursor-pointer py-1 text-xs font-medium">Spoken presentation controls</summary>
            <label className="block text-xs">Verification secret (optional)
              <PrivateInput ref={verification} placeholder="whsec_…" disabled={disabled} maxLength={128} className="mt-1"
                onPrivateChange={v => setSecretError(!!v.trim() && !/^whsec_[a-zA-Z0-9+/]{22,120}={0,2}$/.test(v.trim()))} />
            </label>
            <p className="mt-1 text-xs text-muted-foreground">Saved encrypted for this agent. Find it in Recall → API keys.</p>
            {secretError && <p className="text-xs text-destructive" role="alert">Check the workspace verification secret.</p>}
          </details>}
          <p className="text-xs leading-4 text-muted-foreground">
            <a href={template.url} target="_blank" rel="noreferrer" className="underline">Provider setup</a>
            {" · "}Encrypted for this agent
            {provider === "granola" && " Select Personal notes in Connect → Personal API keys."}
            {provider === "otter" && " Ask your Enterprise admin for API access."}
            {provider === "tldv" && " Open Personal settings → API keys."}
            {provider === "fireflies" && " Find the key in Fireflies → Integrations → API."}
          </p>

        </div>
      )}
      {channel && (
        <div className="space-y-2 text-sm">
          <label htmlFor={id + "-label"} className="block font-medium">Channel label</label>
          <Input id={id + "-label"} placeholder="team-updates" value={label} autoComplete="off" disabled={disabled}
            onChange={(e) => setLabel(e.target.value.replace(/^#/, ""))} maxLength={36} />
          {label && !/^[\w-]{1,36}$/.test(label) && <p role="alert" className="text-xs text-destructive">Use letters, numbers, underscores or hyphens.</p>}
          <label htmlFor={id} className="block font-medium">{discord ? "Discord" : "Slack"} webhook URL</label>
          <PrivateInput id={id} ref={field} disabled={disabled}
            placeholder="Paste the incoming webhook URL" aria-invalid={invalid} aria-describedby={id + "-hint"}
            onPrivateChange={input => {
              const value = input.trim();
              setInvalid(!!value && !urls.test(value));
              setEntered(urls.test(value));
            }} />
          {invalid && <p role="alert" className="text-xs text-destructive">Check the provider and paste the complete incoming webhook URL.</p>}
          <p id={id + "-hint"} className="text-xs leading-4 text-muted-foreground">
            {discord ? "In Discord, open channel settings → Integrations → Webhooks." : "In Slack, add an incoming webhook to your chosen channel."}
            {" "}<a className="underline" target="_blank" rel="noreferrer" href={discord
              ? "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks"
              : "https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/"}>Setup guide</a>
          </p>
          <p className="text-xs leading-4 text-muted-foreground">
            Check the destination in {discord ? "Discord" : "Slack"}. The webhook decides where messages go.
            The label helps you recognize it. Connecting saves the URL encrypted without sending a message.
          </p>
        </div>
      )}
      {linear && (
        <div className="space-y-1.5">
          <label htmlFor={id} className="text-sm font-medium">Linear API key</label>
          <PrivateInput id={id} ref={field} disabled={disabled}
            aria-describedby={id + "-hint"} placeholder="Paste the key for this agent"
            onPrivateChange={value => setEntered(/^\S+$/.test(value.trim()))} />
          <p id={id + "-hint"} className="text-xs leading-4 text-muted-foreground">
            <a href="https://linear.app/settings/api" target="_blank" rel="noreferrer" className="underline">Create a key in Linear</a>.
            {" "}Start with read access to one team. Agent Commons encrypts the key and sends it only to Linear.
          </p>
        </div>
      )}
      {children(ready, takeConfig)}
    </>
  );
}
