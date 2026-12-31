"use client";

import { useState } from "react";
import { MeetingButton, MeetingHint, MeetingTip } from "./meeting-controls";
import { MoreHorizontal, Presentation, ScreenShareOff, CalendarX2, FileText, History, Loader2, LogOut, MessageSquare, Video } from "lucide-react";
import { ConnectorReview } from "@/components/sessions/chat/connector-review";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { McpTool } from "@/types/mcp";

const choices = [
  { key: "join", label: "Join and transcribe", Icon: Video },
  { key: "present", label: "Present a snapshot", Icon: Presentation },
  { key: "stop", label: "Stop sharing", Icon: ScreenShareOff },
  { key: "chat", label: "Message everyone", Icon: MessageSquare },
  { key: "recent", label: "Recent meetings", Icon: History },
  { key: "transcript", label: "Read transcript", Icon: FileText },
  { key: "cancel", label: "Cancel invitation", Icon: CalendarX2 },
  { key: "leave", label: "Leave meeting", Icon: LogOut },
];

export function meetingLabel(name: string) {
  return choices.find(choice => name.endsWith("_" + choice.key))?.label ?? name;
}

export function MeetingActions({ agentId, tools }: { agentId: string; tools: McpTool[] }) {
  const [expand, toggle] = useState(false);
  const [selected, setSelected] = useState<McpTool>();
  const [review, setReview] = useState("");
  const [meetingId, setMeetingId] = useState("");
  const [message, setMessage] = useState("");
  const recall = selected?.toolName.startsWith("agc_recall_");
  const chat = selected?.toolName === "agc_recall_chat";
  const [offset, setOffset] = useState("");
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState(false);

  async function propose(tool: McpTool, args: Record<string, unknown>) {
    if (busy) return;
    setBusy(tool.mcpToolId);
    setFailed(false);
    try {
      const res = await fetch("/api/connected-apps/meeting-reviews", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, actionId: tool.mcpToolId, args }),
      });
      if (!res.ok) throw new Error();
      const { connectorReviewId } = await res.json();
      if (typeof connectorReviewId !== "string" || !/^[a-f0-9-]{36}$/i.test(connectorReviewId)) throw new Error();
      setReview(connectorReviewId);
      setSelected(undefined);
      setMeetingId("");
      setMessage("");
      setOffset("");
    } catch { setFailed(true); }
    finally { setBusy(""); }
  }

  return (
    <div className="space-y-2 py-2">
      <div className="flex flex-wrap items-center gap-1.5 [container-type:inline-size]">
        {choices.map(({ key, label, Icon }) => {
          const tool = tools.find(t => t.toolName.endsWith("_" + key));
          if (!tool || (tools.length > 3 && !expand && key !== "join" && key !== "recent")) return null;
          return (
            <MeetingButton key={key} label={label} variant={key === "join" ? "default" : "outline"}
              disabled={!!busy || tool.approvalMode !== "request"}
              onClick={() => {
                setFailed(false);
                setSelected(undefined);
                setOffset("");
                setMessage("");
                if (key === "join" || key === "recent" || (tool.toolName.startsWith("agc_recall_") && key !== "chat" && key !== "transcript")) void propose(tool, {});
                else setSelected(tool);
              }}>
              {busy === tool.mcpToolId ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Icon aria-hidden className="size-3.5" />}
            </MeetingButton>
          );
        })}
        {tools.length > 3 && <MeetingTip label={expand ? "Fewer actions" : "More meeting actions"}>
          <Button type="button" variant="ghost" size="icon" className="size-9 sm:size-8" aria-expanded={expand} aria-label="More meeting actions" onClick={() => toggle(!expand)}><MoreHorizontal className="size-4" /></Button>
        </MeetingTip>}
        {expand && <MeetingHint label="About meeting actions">Review each action before it runs. Results stay out of the agent’s chat history.</MeetingHint>}
      </div>
      {review && <ConnectorReview key={review} id={review} />}
      {selected && (
        <div className="space-y-2 rounded-xl border bg-background p-3">
          {!recall && <label className="block text-xs font-medium">
            Meeting ID
            <Input className="mt-1" value={meetingId} autoComplete="off" spellCheck={false} maxLength={160}
              onChange={e => setMeetingId(e.target.value.trim())} placeholder="Copy the ID from Recent meetings" />
          </label>}
          {chat && (
            <label className="block text-xs font-medium">Message for everyone
              <Input className="mt-1" autoComplete="off" maxLength={360} value={message} onChange={e => setMessage(e.target.value)}
                placeholder="One line, without links" />
              <span className="mt-1 block font-normal text-muted-foreground">Requires an active meeting invited with Chat or Live voice. {message.length}/360</span>
            </label>
          )}
          {selected.toolName.endsWith("_transcript") && (
            <label className="block text-xs text-muted-foreground">Start at character (optional)
              <Input type="number" min={0} max={8000000} value={offset} placeholder="0" onChange={e => setOffset(e.target.value)} />
            </label>
          )}
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={!!busy || (chat && !message.trim()) || (!recall && !/^[a-z0-9_-]{1,160}$/i.test(meetingId)) ||
              (!!offset && !/^\d{1,7}$/.test(offset))}
              onClick={() => void propose(selected, { ...(!recall && { meetingId }), ...(chat && { text: message }), ...(offset && selected.toolName.endsWith("_transcript") && { offset: Number(offset) }) })}>
              {chat ? "Review message" : "Review transcript"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setSelected(undefined); setMeetingId(""); setMessage(""); }}>Cancel</Button>
          </div>
        </div>
      )}
      {failed && <p role="alert" className="text-xs text-destructive">Couldn’t prepare the review. Check your connection and action permissions.</p>}
    </div>
  );
}
