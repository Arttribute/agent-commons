"use client";

import { useState } from "react";
import { ChevronDown, Clock3, Monitor, Palette, Presentation, SlidersHorizontal, Video, Wrench, X } from "lucide-react";
import type { CommonAgent } from "@/types/agent";
import type { SettingsArea } from "@/lib/tools/chat-settings";
import { MeetingPresenter } from "@/components/mcp/meeting-presenter";
import { MeetingSettings } from "@/components/mcp/meeting-settings";
import { SetupTools } from "@/components/agents/setup/tools";
import { SetupComputer } from "@/components/agents/setup/computer";
import { SetupAppearance } from "@/components/agents/setup/appearance";
import { SetupRoutines } from "@/components/agents/setup/routines";

const options = {
  present: { label: "Present in a meeting", Icon: Presentation },
  meetings: { label: "Meetings", Icon: Video },
  tools: { label: "Tools and permissions", Icon: Wrench },
  routines: { label: "Scheduled tasks", Icon: Clock3 },
  appearance: { label: "Appearance", Icon: Palette },
  computer: { label: "Computer access", Icon: Monitor },
  settings: { label: "Agent settings", Icon: SlidersHorizontal },
};

export function InlineSettings({ agent, sessionId, area, goal, allowComputer, onComputerChange, onToolsChange, onAgentUpdated }: {
  agent: CommonAgent;
  sessionId: string;
  area: SettingsArea;
  goal: string;
  allowComputer: boolean;
  onComputerChange: () => void;
  onToolsChange?: () => void;
  onAgentUpdated?: (agent: CommonAgent) => void;
}) {
  const [current, setCurrent] = useState(area);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || (current === "computer" && !allowComputer)) return null;
  const { Icon, label } = options[current];
  const props = { agentId: agent.agentId, sessionId, local: false, standalone: true, onAnswer: () => setExpanded(false) };
  return (
    <section aria-label="Agent settings in chat" className="not-prose my-3 max-w-xl text-sm text-foreground">
      <div className="flex min-w-0 items-center gap-1">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="flex min-h-10 min-w-0 items-center gap-2 rounded-full border bg-background px-3 text-xs hover:bg-muted">
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="shrink-0 font-medium">{label}</span>
          <bdi className="truncate text-muted-foreground">{agent.name}</bdi>
          <ChevronDown aria-hidden className={`size-3.5 shrink-0 ${expanded ? "rotate-180" : ""}`} />
        </button>
        <button className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"
          type="button" aria-label="Dismiss settings" onClick={() => setDismissed(true)}><X aria-hidden className="size-4" /></button>
      </div>
      {expanded && <div className="mt-2 min-w-0 space-y-3 rounded-2xl border bg-background p-3">
        {current === "settings" && <div className="grid gap-1">
          {(Object.keys(options) as SettingsArea[]).map(key => {
            if (key === "settings" || (key === "computer" && !allowComputer)) return null;
            const { label, Icon } = options[key];
            return <button key={key} type="button" onClick={() => setCurrent(key)}
              className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-left hover:bg-muted">
              <Icon aria-hidden className="size-4" />{label}</button>;
          })}
        </div>}
        {current === "present" && <MeetingPresenter agentId={agent.agentId} />}
        {current === "meetings" && <MeetingSettings agentId={agent.agentId} />}
        {current === "tools" && <SetupTools {...props} goal={goal} onToolsChange={onToolsChange} />}
        {current === "routines" && <SetupRoutines {...props} />}
        {current === "appearance" && <SetupAppearance {...props} agent={agent} onAgentUpdated={onAgentUpdated} />}
        {current === "computer" && <SetupComputer {...props} onComputerChange={onComputerChange} />}
        {current !== "settings" && <button type="button" className="min-h-8 text-xs text-muted-foreground hover:underline"
          onClick={() => setCurrent("settings")}>All agent settings</button>}
      </div>}
    </section>
  );
}
