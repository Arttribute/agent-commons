"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import type { McpServerTemplate } from "@/lib/tools/catalog";
import type { CreateMcpServerRequest } from "@/types/mcp";

export function PresetAccess({ template, disabled, children }: {
  template: McpServerTemplate;
  disabled?: boolean;
  children: (ready: boolean, takeConfig: () => CreateMcpServerRequest["connectionConfig"] | undefined) => ReactNode;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [entered, setEntered] = useState(false);
  const [label, setLabel] = useState("");
  const [invalid, setInvalid] = useState(false);
  const keyIdField = useRef<HTMLInputElement>(null);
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
  const ready = !disabled && (higgsfield ? hasId && entered : provider ? entered && (provider !== "recall" || !!region) : channel ? entered && /^[\w-]{1,36}$/.test(label) : linear ? entered : !template.credential);

  function takeConfig() {
    if (!ready) return;
    if (higgsfield) {
      const keyId = keyIdField.current?.value.trim();
      const keySecret = field.current?.value.trim();
      if (!keyId || !keySecret) return;
      if (keyIdField.current) keyIdField.current.value = "";
      if (field.current) field.current.value = "";
      setHasId(false);
      setEntered(false);
      return { keyId, keySecret };
    }
    if (channel) {
      const url = field.current?.value.trim();
      if (!url || !urls.test(url)) return;
      if (field.current) field.current.value = "";
      setEntered(false);
      setLabel("");
      return { url, channelLabel: label };
    }
    if (!linear && !provider) return { url: template.url };
    const apiKey = field.current?.value.trim();
    if (!apiKey || /\s/.test(apiKey)) return;
    if (field.current) field.current.value = "";
    setEntered(false);
    if (provider) return { provider, apiKey, ...(provider === "recall" && { region }) };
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
            <Input ref={keyIdField} disabled={disabled} type="password" autoComplete="off" spellCheck={false} maxLength={512}
              className="mt-1" onChange={e => setHasId(/^[\x21-\x39\x3b-\x7e]{8,512}$/.test(e.target.value.trim()))} />
          </label>
          <label className="block text-sm font-medium">API key secret
            <Input ref={field} disabled={disabled} type="password" autoComplete="off" spellCheck={false} maxLength={512}
              className="mt-1" onChange={e => setEntered(/^[\x21-\x39\x3b-\x7e]{8,512}$/.test(e.target.value.trim()))} />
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
          <Input id={id} ref={field} type="password" autoComplete="off" spellCheck={false}
            placeholder="Paste a dedicated key for this agent" disabled={disabled} maxLength={2048}
            onChange={e => setEntered(/^[\x21-\x7e]{8,2048}$/.test(e.target.value.trim()))} />
          <p className="text-xs leading-4 text-muted-foreground">
            <a href={template.url} target="_blank" rel="noreferrer" className="underline">Provider setup</a>
            {" · "}Use the narrowest access available. Your key is encrypted. Saving it does not read meetings or test access.
            {provider === "granola" && " Select Personal notes in Connect → Personal API keys."}
            {provider === "otter" && " Ask your Enterprise admin for API access."}
            {provider === "tldv" && " Open Personal settings → API keys."}
            {provider === "fireflies" && " Find the key in Fireflies → Integrations → API."}
          </p>
          {(provider === "recall" || provider === "fireflies") && (
            <p className="text-xs text-muted-foreground">Each invitation requires your approval and participant permission. Provider charges may apply.</p>
          )}
        </div>
      )}
      {channel && (
        <div className="space-y-2 text-sm">
          <label htmlFor={id + "-label"} className="block font-medium">Channel label</label>
          <Input id={id + "-label"} placeholder="team-updates" value={label} autoComplete="off" disabled={disabled}
            onChange={(e) => setLabel(e.target.value.replace(/^#/, ""))} maxLength={36} />
          {label && !/^[\w-]{1,36}$/.test(label) && <p role="alert" className="text-xs text-destructive">Use letters, numbers, underscores or hyphens.</p>}
          <label htmlFor={id} className="block font-medium">{discord ? "Discord" : "Slack"} webhook URL</label>
          <Input id={id} ref={field} type="password" autoComplete="off" spellCheck={false} disabled={disabled}
            placeholder="Paste the incoming webhook URL" aria-invalid={invalid} aria-describedby={id + "-hint"}
            onChange={(e) => {
              const value = e.target.value.trim();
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
          <Input id={id} ref={field} type="password" autoComplete="off" disabled={disabled}
            aria-describedby={id + "-hint"} placeholder="Paste the key for this agent" spellCheck={false}
            onChange={(e) => setEntered(/^\S+$/.test(e.target.value.trim()))} />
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
