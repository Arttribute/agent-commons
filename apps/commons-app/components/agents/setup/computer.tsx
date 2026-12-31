"use client";

import { useEffect, useState } from "react";
import { Check, FolderOpen, Globe2, Loader2, Monitor, SquareTerminal } from "lucide-react";
import { useComputerTheme } from "@/components/computers/computer-theme";
import { TrafficLights } from "@/components/computers/desktop-window";
import { MacFileIcon, MacFolderIcon } from "@/components/computers/mac-icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { UpgradeDialog, upgradePromptFrom, type UpgradePrompt } from "@/components/billing/upgrade-dialog";
import {
  isActiveComputer,
  type AgentComputer,
  type AgentComputerConfig,
} from "@/components/computers/computer-types";
import { LocalComputerSurface } from "@/components/computers/local-computer-surface";
import type { SetupQuestionProps } from "./agent-setup-chat";
import { SetupActions } from "./actions";

const permissions = [
  ["allowBrowser", "Browser"],
  ["allowTerminal", "Terminal"],
  ["allowFilesystem", "Files"],
  ["allowAgentStart", "Let me wake it when needed"],
] as const;

// Render the workspace's own theme and icons with sample content. Preview
// tabs are entirely local, separate from enabling or waking a computer.
function WorkspacePreview() {
  const { wallpaper, tokens, mode } = useComputerTheme();
  const [view, setView] = useState("Files");
  const tabs = { Files: FolderOpen, Browser: Globe2, Terminal: SquareTerminal };
  return (
    <div className="overflow-hidden rounded-xl border" aria-label="Computer preview" role="group">
      <div className={cn("flex flex-wrap items-center justify-between gap-1 px-2 py-1 text-[11px]", tokens.panel)}>
        <span className={tokens.textDim}>Preview</span>
        <div className="flex items-center gap-0.5">
          {Object.entries(tabs).map(([name, Icon]) => (
            <button type="button" key={name} aria-pressed={view === name} onClick={() => setView(name)}
              className={cn("flex items-center gap-1 rounded-md px-1.5 py-1.5", view === name ? tokens.switcherActive : tokens.switcherIdle)}>
              <Icon className="size-3" />{name}
            </button>
          ))}
        </div>
      </div>
      <div style={wallpaper} className="relative aspect-video w-full">
        <div className={cn("absolute inset-[8%] flex flex-col overflow-hidden rounded-lg border shadow-sm", tokens.panel)}>
          <div className={cn("flex shrink-0 items-center gap-3 border-b px-2.5 py-1.5 text-xs", tokens.topBar)}>
            <TrafficLights tone={mode} />
            {view === "Files" ? "Workspace" : view === "Browser" ? "agentcommons.io" : "Terminal"}
          </div>
          {view === "Files" ? (
            <div className="flex flex-1 items-center justify-evenly text-center text-xs">
              <span><MacFolderIcon className="mx-auto size-10 sm:size-12" />Projects</span>
              <span><MacFolderIcon className="mx-auto size-10 sm:size-12" />Reports</span>
              <span><MacFileIcon name="Notes.md" className="mx-auto size-10 sm:size-12" />Notes.md</span>
            </div>
          ) : view === "Terminal" ? (
            <pre className="flex-1 whitespace-pre-wrap bg-zinc-950 px-3 py-2 text-xs leading-5 text-zinc-100"><span className="text-emerald-300">workspace %</span> ls{"\n"}Projects   Reports   Notes.md</pre>
          ) : (
            <div className="grid flex-1 place-content-center justify-items-center gap-1">
              <span className="font-medium">Agent Commons</span>
              <span className={cn("text-xs", tokens.textDim)}>Your workspace</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SetupComputer({
  local,
  technical,
  agentId,
  sessionId,
  onAnswer,
  onComputerChange,
}: SetupQuestionProps & { onComputerChange: () => void }) {
  const root = `/api/agents/${encodeURIComponent(agentId)}/computer`;
  const [draft, setDraft] = useState<AgentComputerConfig>();
  const [computer, setComputer] = useState<AgentComputer | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [upgrade, setUpgrade] = useState<UpgradePrompt | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (local) return;
    let active = true;
    setError("");
    setBusy(true);
    const options = { cache: "no-store", signal: AbortSignal.timeout(15000) } as const;
    Promise.all([fetch(root + "/config", options), fetch(root, options)])
      .then(async ([config, instance]) => {
        if (!config.ok || !instance.ok) throw new Error();
        const [{ data }, status] = await Promise.all([config.json(), instance.json()]);
        if (!active) return;
        if (typeof data?.enabled !== "boolean") throw new Error();
        setDraft(data);
        setComputer(status.data?.computer ?? status.data);
      })
      .catch(() => {
        if (active) setError("Couldn’t check this computer.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [root, local, retry]);

  async function configure(start: boolean) {
    if (busy || !draft) return;
    setBusy(true);
    setError("");
    try {
      const { allowBrowser, allowTerminal, allowFilesystem, allowAgentStart, idleTtlMinutes } = draft;
      const response = await fetch(root + (start ? "/wake" : "/config"), {
        method: start ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          start
            ? { sessionId }
            : {
                enabled: true,
                allowBrowser,
                allowTerminal,
                allowFilesystem,
                allowAgentStart,
                idleTtlMinutes,
              }
        ),
      });
      const payload = await response.json();
      const prompt = upgradePromptFrom(response.status, payload);
      if (prompt) {
        setUpgrade(prompt);
        return;
      }
      if (!response.ok)
        throw new Error(payload.error?.message || payload.message || "Unable to set up this computer.");
      if (start) {
        const instance = payload.data?.computer ?? payload.data;
        if (!instance?.computerId || !isActiveComputer(instance))
          throw new Error("The computer couldn’t start. Try again.");
        setComputer(instance);
      } else {
        if (!payload.data?.enabled) throw new Error("The computer is still disabled.");
        setDraft(payload.data);
      }
      onComputerChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t set up this computer.");
    } finally {
      setBusy(false);
    }
  }

  if (local)
    return (
      <>
        <p className="mb-3 text-sm text-muted-foreground">
          I can work with files and run commands on this device with your approval.
        </p>
        <LocalComputerSurface
          agentId={agentId}
          conversationId={sessionId}
          embedded
          className="max-h-72 overflow-auto rounded-xl border"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            className="rounded-full"
            onClick={() => onAnswer("Use this computer with my approval.")}
          >
            Use this computer
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => onAnswer("Not now")}
          >
            Not now
          </Button>
        </div>
      </>
    );

  const running = isActiveComputer(computer);
  return (
    <>
      <p className="mb-3 max-w-xl text-sm leading-5 text-muted-foreground">
        {technical ? "A separate workspace lets me run code, test changes and keep files between chats." :
          "I can use connected apps without a computer. Add one if I’ll need a browser, files or a terminal."} Running it uses credits.
      </p>
      <div className="max-w-xl space-y-3 rounded-2xl border bg-card p-3.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Monitor className="size-4" />
          Agent computer
          {draft?.enabled && (
            <span className="ml-auto flex items-center gap-1 text-xs">
              <Check className="size-3.5" />
              {running
                ? computer?.status === "running" || computer?.status === "idle"
                  ? "Running"
                  : "Starting"
                : "Enabled"}
            </span>
          )}
        </div>
        {!running && <WorkspacePreview />}
        {!draft && busy && (
          <p role="status" className="text-sm text-muted-foreground">
            Checking settings…
          </p>
        )}
        {draft && !draft.enabled && (
          <>
            <div className="divide-y divide-border">
              {permissions.map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2 py-2 text-sm">
                  {label}
                  <Switch
                    aria-label={label}
                    checked={Boolean(draft[key])}
                    disabled={busy}
                    onCheckedChange={(value) => setDraft({ ...draft, [key]: value })}
                  />
                </label>
              ))}
              <label className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                Sleep after
                <select
                  className="rounded-lg border bg-background px-2 py-1 text-sm"
                  value={draft.idleTtlMinutes}
                  disabled={busy}
                  onChange={(e) => setDraft({ ...draft, idleTtlMinutes: Number(e.target.value) })}
                >
                  {Array.from(new Set([15, 30, 60, 120, draft.idleTtlMinutes])).map((n) => (
                    <option value={n} key={n}>
                      {n} minutes idle
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={busy || !(draft.allowBrowser || draft.allowTerminal || draft.allowFilesystem)}
              className="gap-2 rounded-full"
              onClick={() => void configure(false)}
            >
              {busy && <Loader2 className="size-4 animate-spin" />}Enable computer
            </Button>
          </>
        )}
        {draft?.enabled && !running && (
          <>
            <p className="text-sm text-muted-foreground">
              {draft.allowAgentStart
                ? "I can start it when I need it."
                : "You can start it from the computer button in chat."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              className="gap-2 rounded-full"
              onClick={() => void configure(true)}
            >
              {busy && <Loader2 className="size-4 animate-spin" />}Start now
            </Button>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}{" "}
            <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>
              Check again
            </button>
          </p>
        )}
      </div>
      <SetupActions
        onAnswer={onAnswer}
        disabled={busy}
        loading={!draft && busy}
        finish
        answer={draft?.enabled ? `Computer enabled for ${permissions.slice(0, 3).filter(([key]) => draft[key]).map(([, name]) => name.toLowerCase()).join(", ")}. ${draft.allowAgentStart ? "You can wake it when needed." : "I’ll start it myself."}` : undefined}
      />
      <UpgradeDialog
        prompt={upgrade}
        onOpenChange={(open) => {
          if (!open) setUpgrade(null);
        }}
      />
    </>
  );
}
