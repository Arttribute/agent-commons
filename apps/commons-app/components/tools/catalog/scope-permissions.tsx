"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck, Unplug } from "lucide-react";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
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

/**
 * Claude-connectors-style permission list for an OAuth tool: each scope is a
 * capability row with a toggle. Applying changes re-runs the OAuth consent
 * flow with exactly the selected scopes.
 */
export function ScopePermissions({
  item,
  returnUrl,
  title = "Permissions",
  subtitle,
  onAuthorize,
}: {
  item: ToolCatalogItem;
  returnUrl: string;
  /** Panel heading — override to position this as account-level access */
  title?: string;
  subtitle?: string;
  onAuthorize?: (scopes: string[]) => Promise<void>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const remotePermissions = item.authProviderKey === "hubspot_mcp";
  const requested = useMemo(() => item.oauthScopes ?? [], [item]);
  const granted = useMemo(() => new Set(item.grantedScopes ?? []), [item]);
  const pending = new Set(item.pendingScopes);
  const available = [...selected].filter((scope) => !pending.has(scope));
  const waiting = requested.some((scope) => pending.has(scope));
  const connected = item.status === "connected";
  const providerUnavailable = item.status === "needs_configuration";
  const connectionLabel = [
    "google_workspace",
    "google",
    "google_oauth",
  ].includes(item.authProviderKey ?? "")
    ? "Google Workspace account (all Google tools)"
    : `${item.displayName} account`;

  useEffect(() => {
    // New grants always require an explicit selection.
    setSelected(new Set(requested.filter((scope) => granted.has(scope))));
  }, [item.id, connected, requested, granted]);

  if ((!remotePermissions && requested.length === 0) || !item.authProviderKey) return null;

  const toggle = (scope: string) => {
    if (pending.has(scope) || granted.has(scope) || applying || providerUnavailable) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(scope)) next.delete(scope);
      else next.add(scope);
      return next;
    });
  };

  const dirty =
    selected.size !== requested.filter((scope) => granted.has(scope)).length ||
    [...selected].some((scope) => !granted.has(scope));

  const apply = async () => {
    if (!remotePermissions && available.length === 0) return;
    setApplying(true);
    if (onAuthorize) {
      try { await onAuthorize(available); }
      finally { setApplying(false); }
      return;
    }
    const url = `/oauth/connect?provider=${encodeURIComponent(item.authProviderKey!)}&scopes=${encodeURIComponent(available.join(" "))}&label=${encodeURIComponent(item.displayName)}&returnUrl=${encodeURIComponent(returnUrl)}`;
    router.push(url);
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
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3 pb-2">
        <div>
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs text-muted-foreground">
            {subtitle ?? `Choose permissions for this account.`}
          </p>
        </div>
        <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
      </div>

      {(item.id === "oauth:zoom" || item.id === "oauth:teams") && !providerUnavailable && (
        <p className="pb-2 text-xs text-muted-foreground">
          {item.id === "oauth:zoom" ? "Zoom shares your profile to identify the host." :
            "Microsoft shares your profile and allows access to refresh while you’re away."}
        </p>
      )}
      {item.category === "google_workspace" && (
        <p className="pb-2 text-xs text-muted-foreground">Google also shares your account ID and email. Gmail, Calendar, Meet, Drive and Sheets share one connection. Disconnecting removes all Google access here.{" "}
          <a className="underline underline-offset-2" href="/privacy#google-workspace" target="_blank" rel="noopener noreferrer">How we handle Google data</a>
        </p>
      )}
      {waiting && (
        <p className="pb-2 text-xs text-muted-foreground">Actions marked “Awaiting verification” are paused, even if you already granted access.</p>
      )}
      {remotePermissions && <p className="text-xs text-muted-foreground">Choose your HubSpot account and permissions on its approval screen. Available tools follow those permissions.</p>}
      <div className="divide-y divide-border/70 rounded-xl border border-border">
        {requested.map((scope) => {
          const { label, hint } = scopeLabel(scope);
          const isGranted = granted.has(scope);
          return (
            <div key={scope} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{label}</p>
                  {pending.has(scope) ? (
                    <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground">Awaiting verification</span>
                  ) : connected && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-px text-[10px] font-medium",
                        isGranted
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-300/15 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {isGranted ? "granted" : "not granted"}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{hint}</p>
                {isGranted && (
                  <p className="text-xs text-muted-foreground">
                    Disconnect the account to remove this granted permission.
                  </p>
                )}
              </div>
              <Switch
                checked={selected.has(scope)}
                onCheckedChange={() => toggle(scope)}
                disabled={isGranted || pending.has(scope) || applying || providerUnavailable}
                aria-label={`Allow: ${label}`}
              />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <p className="min-w-36 flex-1 text-[11px] leading-4 text-muted-foreground">
          {providerUnavailable
            ? `${item.statusLabel}. No account permission is required until this connection opens.`
            : item.id === "oauth:zoom" || item.id === "oauth:teams"
              ? "Only you can use these controls. The agent won’t join or record a call."
            : item.id === "google:meet"
              ? "Room controls are private to you. Connecting Google Meet won’t invite an agent or start capturing a call."
            : item.category === "google_workspace"
              ? "Review each action in a private chat. Results open only for you. Anything you type or paste into chat may be sent to your model and saved in history."
              : "Choose actions separately for each agent. Connected data may be sent to your selected model and saved in chat history."}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {!onAuthorize && item.oauthConnectionId && (
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              onClick={disconnect}
              disabled={disconnecting || applying}
            >
              {disconnecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Unplug className="h-3.5 w-3.5" />
              )}
              Disconnect
            </Button>
          )}
          <Button
            size="sm"
            className="h-8"
            onClick={apply}
            disabled={
              providerUnavailable ||
              applying ||
              disconnecting ||
              (!remotePermissions && available.length === 0) ||
              (connected && !dirty && !remotePermissions)
            }
          >
            {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {providerUnavailable
              ? "Unavailable"
              : connected
                ? remotePermissions ? "Review permissions" : "Add permissions"
                : "Connect"}
          </Button>
        </div>
      </div>
    </div>
  );
}
