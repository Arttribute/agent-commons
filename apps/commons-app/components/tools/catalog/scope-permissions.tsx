"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Unplug } from "lucide-react";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { MeetingHint } from "@/components/mcp/meeting-controls";
import { useToast } from "@/hooks/use-toast";

/** Friendly names for well-known OAuth scopes; falls back to the scope's tail */
const SCOPE_LABELS: Record<string, { label: string; hint: string }> = {
  "meeting:write:meeting": { label: "Schedule meetings", hint: "Create a Zoom meeting as host" },
  "meeting:read:meeting": { label: "View details", hint: "Look up a meeting you host by its ID" },
  "cloud_recording:read:meeting_transcript": { label: "Read transcripts", hint: "Open an available Zoom transcript" },
  "Calendars.ReadWrite": { label: "Schedule meetings", hint: "Microsoft grants calendar read and write access. Here you can create a Teams event." },
  "OnlineMeetings.Read": { label: "View details", hint: "Find a meeting by its Teams link" },
  "OnlineMeetingTranscript.Read.All": { label: "Read transcripts", hint: "Read available transcripts for meetings you can access. Admin approval may be needed." },
  "channels:read": { label: "List public channels", hint: "Find public channel names and IDs without reading messages" },
  "chat:write": { label: "Post messages", hint: "Send a message as the Slack bot in a channel it has joined" },
  "profile:read": { label: "Read profile", hint: "Identify the Canva account you connect" },
  "design:meta:read": { label: "Find designs", hint: "Search your designs and see their titles and IDs" },
  "design:content:write": { label: "Create designs", hint: "Canva includes design content read access with write access. This action creates a blank design." },
  "read:user": { label: "Read GitHub profile", hint: "Identify the account you connect" },
  repo: { label: "Read and write repositories", hint: "GitHub includes public and private code, issues and pull requests. Grant only if needed." },
  "https://www.googleapis.com/auth/drive.metadata.readonly": {
    label: "Search Drive", hint: "See file names and metadata across Drive, without opening file contents",
  },
  "https://www.googleapis.com/auth/meetings.space.settings": {
    label: "Meeting settings", hint: "See and edit your Meet settings, including automatic transcripts and smart notes",
  },
  "https://www.googleapis.com/auth/meetings.space.created": {
    label: "Create meetings", hint: "Create and manage Meet rooms created here",
  },
  "https://www.googleapis.com/auth/meetings.space.readonly": {
    label: "Past calls", hint: "Read available call records, transcripts and smart notes links for meetings you can access",
  },
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly": {
    label: "List calendars", hint: "See the calendars you subscribe to",
  },
  "https://www.googleapis.com/auth/calendar.events.owned.readonly": {
    label: "Read events", hint: "See event details on calendars you own. This action reads your primary calendar.",
  },
  "https://www.googleapis.com/auth/spreadsheets.readonly": {
    label: "Read spreadsheets", hint: "Read cells in any spreadsheet you can access",
  },
  oauth: { label: "Connect account", hint: "Authorize access to your HubSpot account" },
  "crm.objects.contacts.read": { label: "Read contacts and notes", hint: "Find CRM contacts and their notes" },
  "crm.objects.contacts.write": { label: "Manage contacts and notes", hint: "Create or update CRM contacts and notes" },
  "tweet.read": {
    label: "Read posts",
    hint: "Read posts visible to the connected X account",
  },
  "tweet.write": {
    label: "Publish posts",
    hint: "Publish, reply to, quote, and delete posts",
  },
  "users.read": {
    label: "Read profiles",
    hint: "Identify the connected account and public X profiles",
  },
  "offline.access": {
    label: "Stay connected",
    hint: "Refresh access without asking you to reconnect every two hours",
  },
  "https://www.googleapis.com/auth/gmail.readonly": {
    label: "Read email",
    hint: "Search and read messages",
  },
  "https://www.googleapis.com/auth/gmail.compose": {
    label: "Draft email",
    hint: "Create and update drafts",
  },
  "https://www.googleapis.com/auth/gmail.send": {
    label: "Send email",
    hint: "Send messages on your behalf",
  },
  "https://www.googleapis.com/auth/drive.file": {
    label: "Files it creates",
    hint: "Access only files created through the tool",
  },
  "https://www.googleapis.com/auth/drive.readonly": {
    label: "Read Drive files",
    hint: "Browse and read existing files",
  },
  "https://www.googleapis.com/auth/calendar.readonly": {
    label: "Read calendar",
    hint: "Check availability and list events",
  },
  "https://www.googleapis.com/auth/calendar.events.owned": {
    label: "Manage events",
    hint: "Google grants access to view, edit and delete events on calendars you own. This action creates events on your primary calendar.",
  },
  "https://www.googleapis.com/auth/documents": {
    label: "Read & write Docs",
    hint: "Create and edit documents",
  },
  "https://www.googleapis.com/auth/spreadsheets": {
    label: "Read & write Sheets",
    hint: "Read and update spreadsheets",
  },
  "https://www.googleapis.com/auth/presentations": {
    label: "Read & write Slides",
    hint: "Create and update presentations",
  },
  "https://www.googleapis.com/auth/chat.messages": {
    label: "Send chat messages",
    hint: "Post to Google Chat spaces",
  },
  "https://www.googleapis.com/auth/contacts.readonly": {
    label: "Read contacts",
    hint: "Look up people and contact details",
  },
  "https://www.googleapis.com/auth/tasks": {
    label: "Manage tasks",
    hint: "Create and update task lists",
  },
  "https://www.googleapis.com/auth/forms.body": {
    label: "Create & edit forms",
    hint: "Build forms and questions",
  },
};

export function scopeLabel(scope: string) {
  const known = SCOPE_LABELS[scope];
  if (known) return known;
  const tail = scope.split("/").pop() ?? scope;
  return { label: tail.replace(/[._-]/g, " "), hint: scope };
}

// OAuth grants and Agent Commons permission choices are separate. Never
// treat a saved switch as proof that Google authorized an operation.
export function ScopePermissions({
  item,
  returnUrl,
  title = "Permissions",
  subtitle,
  onAuthorize,
  onPermissionSaved,
}: {
  item: ToolCatalogItem;
  returnUrl: string;
  /** Panel heading — override to position this as account-level access */
  title?: string;
  subtitle?: string;
  onAuthorize?: (scopes: string[]) => Promise<void>;
  onPermissionSaved?: (scope: string, enabled: boolean) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const reviewId = useId();
  const workspace = item.category === "google_workspace";
  const canSave = workspace && item.supportsWorkspacePermissions !== false;
  const remotePermissions = item.authProviderKey === "hubspot_mcp";
  const requested = useMemo(() => item.oauthScopes ?? [], [item.oauthScopes]);
  const granted = useMemo(() => new Set([...(item.grantedScopes ?? []), ...(item.coveredScopes ?? [])]),
    [item.grantedScopes, item.coveredScopes]);
  const pending = new Set(item.pendingScopes);
  const available = requested.filter(s => selected.has(s) && !pending.has(s) && (!workspace || !granted.has(s)));
  const connected = workspace ? !!item.oauthConnectionId : item.status === "connected";
  const providerUnavailable = item.status === "needs_configuration";
  const connectionLabel = workspace ? "Google Workspace account (all Google tools)" : `${item.displayName} account`;
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(canSave);
  const [refresh, reload] = useState(0);
  const [saved, setSaved] = useState(false);
  const endpoint = "/api/oauth/workspace-permissions";

  useEffect(() => {
    const controller = new AbortController();
    setSelected(new Set(requested.filter(scope => granted.has(scope) && !item.disabledScopes?.includes(scope))));
    setError("");
    setSaved(false);
    if (!canSave) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const { choices } = await response.json();
      if (controller.signal.aborted) return;
      if (!choices || typeof choices !== "object" || Array.isArray(choices)) throw new Error();
      setSelected(new Set(requested.filter(scope => typeof choices[scope] === "boolean" ? choices[scope] : granted.has(scope))));
      setLoading(false);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t load permissions.");
    });
    return () => controller.abort();
  }, [canSave, item.id, item.oauthConnectionId, item.disabledScopes, requested, granted, refresh]);

  if ((!remotePermissions && requested.length === 0) || !item.authProviderKey) return null;
  const busy = !!saving || applying || disconnecting;
  const update = async (scope: string) => {
    if (busy || loading || (!canSave && (pending.has(scope) || granted.has(scope) || providerUnavailable))) return;
    const enabled = !selected.has(scope);
    const next = new Set(selected);
    if (enabled) next.add(scope);
    else next.delete(scope);
    setSelected(next);
    if (!canSave) return;
    setSaved(false);
    setError("");
    setSaving(scope);
    try {
      const result = await fetch(endpoint, {
        method: "PUT", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, enabled }),
      });
      if (!result.ok) throw new Error();
      const response = await result.json();
      if (response.scope !== scope || response.enabled !== enabled) throw new Error();
      setSaved(true);
      onPermissionSaved?.(scope, enabled);
    } catch {
      setSelected(selected);
      setLoading(true);
      setError("Couldn’t confirm the change.");
    } finally {
      setSaving("");
    }
  };

  const newGrant = available.some(scope => !granted.has(scope));
  const apply = async () => {
    if (busy || providerUnavailable || (!workspace && !remotePermissions && !available.length)) return;
    // Identity-only linking is available even when every product scope is in review.
    const scopes = workspace && !available.length ? ["openid", "email"] : available;
    setApplying(true);
    if (onAuthorize) {
      try { await onAuthorize(scopes); }
      finally { setApplying(false); }
      return;
    }
    const params = new URLSearchParams({ provider: item.authProviderKey!, scopes: scopes.join(" "), label: item.displayName, returnUrl });
    router.push("/oauth/connect?" + params);
  };

  const disconnect = async () => {
    if (!item.oauthConnectionId) return;
    if (
      !window.confirm(
        `Disconnect the ${connectionLabel}? Agents and tools will immediately lose this account access.`,
      )
    ) {
      return;
    }
    setDisconnecting(true);
    try {
      const response = await fetch(
        `/api/oauth/connections/${item.oauthConnectionId}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(
          payload.message || payload.error || "Could not disconnect account",
        );
      }
      window.location.assign(returnUrl);
    } catch (error) {
      toast({
        title: "Disconnect failed",
        description:
          error instanceof Error
            ? error.message
            : "Could not disconnect account",
        variant: "destructive",
      });
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{workspace ? "Access in Agent Commons" : title}</span>
        <MeetingHint label={workspace ? "About Google access" : "About account permissions"}>
          {workspace ? "Google shares your account ID and email. Turning off a switch blocks that action here for all agents. Disconnecting removes all Google tools together. Results open privately." :
            item.id === "oauth:zoom" || item.id === "oauth:teams" ? "Only you can use these controls. Adding access does not invite an agent." :
            "Review your agent’s actions separately. Connected data may reach your model and chat history."}
        </MeetingHint>
        {workspace && <a href="/privacy#google-workspace" target="_blank" rel="noreferrer"
          className="ml-auto underline underline-offset-2">Google data</a>}
      </div>
      {subtitle && !workspace && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      {!!requested.length && <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {requested.map(scope => {
          const { label, hint } = scopeLabel(scope);
          const review = pending.has(scope);
          const locked = !canSave && (granted.has(scope) || review || providerUnavailable);
          return (
            <div key={scope} className="flex min-h-12 items-center justify-between gap-2 px-3 py-2">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
                <span className="break-words text-sm font-medium">{label}</span>
                <MeetingHint label={"About " + label}>{hint}</MeetingHint>
                {saving === scope && <Loader2 className="size-3.5 animate-spin" aria-label="Saving" />}
                {review && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">In review</span>}
              </div>
              {locked && granted.has(scope) ? <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Granted</span> :
                <Switch className="data-[state=unchecked]:bg-zinc-300 dark:data-[state=unchecked]:bg-zinc-600" checked={selected.has(scope)} onCheckedChange={() => void update(scope)}
                  disabled={busy || loading || locked} aria-label={`Allow: ${label}`}
                  aria-describedby={review ? reviewId : undefined} />}
            </div>
          );
        })}
      </div>}
      {workspace && !canSave && !providerUnavailable && <p className="text-xs text-muted-foreground">
        Google sign-in is available. Reopen Tools after the update to edit saved access.
      </p>}
      {workspace && !!pending.size && <p id={reviewId} className="text-xs text-muted-foreground">
        Actions in review need Google approval.
      </p>}
      {workspace && !connected && !available.length &&
        <p className="text-xs text-muted-foreground">Only your Google ID and email will be requested.</p>}
      {providerUnavailable && <p className="text-xs text-muted-foreground">{item.statusLabel}</p>}
      {error && <p role="alert" className="text-xs text-destructive">
        {error} <button type="button" className="underline" onClick={() => reload(value => value + 1)}>Retry</button>
      </p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {workspace && <span className="mr-auto text-xs text-muted-foreground" role="status">
          {loading && !error ? "Loading…" : saved ? "Saved" : ""}
        </span>}
        {!onAuthorize && item.oauthConnectionId &&
          <Button size="sm" variant="ghost" className="h-8 px-2 text-muted-foreground" onClick={disconnect} disabled={busy}>
            {disconnecting ? <Loader2 className="size-3.5 animate-spin" /> : <Unplug className="size-3.5" />}
            Disconnect
          </Button>}
        {!providerUnavailable && (!connected || newGrant || remotePermissions) &&
          <Button size="sm" className="h-8" onClick={() => void apply()}
            disabled={busy || loading || (!workspace && !remotePermissions && !available.length)}>
            {applying && <Loader2 className="size-3.5 animate-spin" />}
            {connected ? remotePermissions ? "Review permissions" : "Grant access" : workspace ? "Connect Google" : "Connect"}
          </Button>}
      </div>
    </div>
  );
}
