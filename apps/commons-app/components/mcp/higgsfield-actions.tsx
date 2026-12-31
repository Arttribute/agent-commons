"use client";

import { useState } from "react";
import { Image as ImageIcon, Video, FileSearch } from "lucide-react";
import { ConnectorReview } from "@/components/sessions/chat/connector-review";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { McpTool } from "@/types/mcp";

const actions = [
  { key: "image", label: "Generate image", Icon: ImageIcon },
  { key: "video", label: "Generate video", Icon: Video },
  { key: "status", label: "Check generation", Icon: FileSearch },
];

export function mediaLabel(name: string) {
  return actions.find(a => name === "agc_higgsfield_" + a.key)?.label ?? name;
}

export function HiggsfieldActions({ agentId, tools }: { agentId: string; tools: McpTool[] }) {
  const [selected, setSelected] = useState("");
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspect] = useState("16:9");
  const [requestId, setId] = useState("");
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = tools.find(t => t.toolName === "agc_higgsfield_" + selected);
  const status = selected === "status";
  const valid = status ? /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId) : prompt.trim().length > 0;

  async function prepare() {
    if (busy || !valid || current?.approvalMode !== "request") return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/connected-apps/higgsfield-reviews", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, actionId: current.mcpToolId, args: status ? { requestId } : { prompt, aspectRatio } }),
      });
      if (!res.ok) throw new Error();
      const { connectorReviewId } = await res.json();
      if (typeof connectorReviewId !== "string" || !/^[a-f0-9-]{36}$/i.test(connectorReviewId)) throw new Error();
      setReview(connectorReviewId);
      setSelected("");
      setPrompt("");
      setId("");
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-2 py-2">
      <div className="flex flex-wrap gap-1.5">
        {actions.map(({ key, label, Icon }) => (
          <Button key={key} type="button" variant={selected === key ? "default" : "outline"} size="sm"
            className="gap-1.5 rounded-lg text-xs" aria-pressed={selected === key}
            disabled={busy || !tools.some(t => t.toolName === "agc_higgsfield_" + key && t.approvalMode === "request")}
            onClick={() => { setSelected(key); setFailed(false); }}>
            <Icon aria-hidden className="size-3.5" />{label}
          </Button>
        ))}
      </div>
      {current?.approvalMode === "request" && (
        <div className="space-y-2 rounded-xl border bg-background p-3 text-xs">
          {status ? (
            <label className="block font-medium">Higgsfield request ID
              <Input className="mt-1" value={requestId} autoComplete="off" spellCheck={false} maxLength={36}
                onChange={event => setId(event.target.value.trim())} placeholder="Copy from the private generation receipt" />
            </label>
          ) : (
            <>
              <label className="block font-medium">Prompt
                <textarea className="mt-1 w-full rounded-md border bg-background p-2 text-sm" maxLength={2000} rows={4}
                  placeholder="Describe the scene" autoComplete="off" value={prompt} onChange={event => setPrompt(event.target.value)} />
              </label>
              <label className="block">Aspect ratio
                <select className="ml-2 rounded-md border bg-background p-1.5" value={aspectRatio} onChange={event => setAspect(event.target.value)}>
                  {["16:9", "9:16", "1:1"].map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            </>
          )}
          <Button type="button" size="sm" disabled={busy || !valid} onClick={() => void prepare()}>Review request</Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setSelected(""); setPrompt(""); setId(""); }}>Cancel</Button>
        </div>
      )}
      {failed && <p role="alert" className="text-xs text-destructive">Couldn’t prepare the review. Check the action and inputs.</p>}
      {review && <ConnectorReview key={review} id={review} />}
    </div>
  );
}
