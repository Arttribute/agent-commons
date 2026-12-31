"use client";

import { useEffect, useState } from "react";
import { Loader2, Bot, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApprovalChoice, type ApprovalMode } from "./agent-action";

type Profile = {
  provider: "instagram" | "x";
  enabled: boolean;
  connected: boolean;
  handle?: string;
  approvalMode: "never" | "request";
  reconnect: boolean;
};

export function SocialAccount({ agentId, provider }: { agentId: string; provider: string }) {
  const [account, setAccount] = useState<Profile>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [labeled, setLabeled] = useState(false);
  const path = "/api/socials/" + encodeURIComponent(agentId);
  const instagram = provider === "instagram";
  const name = instagram ? "Instagram" : "X";
  const reason = "Public posts need approval each time.";

  useEffect(() => {
    let cancelled = false;
    setAccount(undefined);
    setError("");
    setLabeled(false);
    void fetch(path, { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      const profile = data.profiles.find((entry: Profile) => entry.provider === provider);
      if (!profile) throw new Error();
      if (!cancelled) setAccount(profile);
    }).catch(() => { if (!cancelled) setError("Couldn’t load account permissions. Reopen Tools to retry."); });
    return () => { cancelled = true; };
  }, [path, provider]);

  async function update(method: "POST" | "PATCH" | "DELETE", approvalMode?: ApprovalMode) {
    if (busy || !account || approvalMode === "automatic") return;
    if (method === "DELETE" && !window.confirm(`Disconnect @${account.handle} and cancel any pending posts?`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${path}/${provider}${method === "POST" ? "/connect" : ""}`, {
        method, headers: { "Content-Type": "application/json" },
        body: method === "PATCH" ? JSON.stringify({ approvalMode, labeled }) : undefined,
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (method === "POST") {
        const url = new URL(result.authorizationUrl);
        if (url.origin !== (instagram ? "https://www.instagram.com" : "https://x.com") ||
            url.pathname !== (instagram ? "/oauth/authorize" : "/i/oauth2/authorize")) throw new Error();
        sessionStorage.setItem("oauthReturnUrl", `/studio/agents/${agentId}?section=tools&app=oauth%3A${provider}`);
        sessionStorage.setItem("oauthProviderLabel", name);
        window.location.assign(url.href);
      } else if (method === "PATCH" && result.approvalMode === approvalMode) {
        setAccount({ ...account, approvalMode: result.approvalMode });
        setLabeled(false);
      } else if (method === "DELETE" && result.disconnected) {
        setAccount({ ...account, connected: false, handle: undefined, approvalMode: "never" });
        setLabeled(false);
      } else throw new Error();
    } catch {
      setError(method === "PATCH" ? "Check that the public bio starts with “AI agent” and reconnect if needed." :
        "Couldn’t update this account. Check its permissions and try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3 rounded-xl border p-4 text-sm">
      <div className="flex items-center gap-2">
        <Bot className="size-4" aria-hidden />
        <span className="font-medium">{account?.handle ? `@${account.handle}` : `${name} profile`}</span>
        <span className="rounded-md bg-muted px-2 py-1 text-xs">AI agent</span>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Use a dedicated {instagram ? "Professional account" : "account"} you manage. Start its public bio with
        {" "}<strong>AI agent</strong> and identify the human operator.
        {!instagram && <> Turn on the <a className="inline-flex items-center gap-1 underline" href="https://help.x.com/en/using-x/automated-account-labels" rel="noreferrer" target="_blank">automated account label <ExternalLink className="size-3" /></a> and link the managing account.</>}
      </p>
      <div className="rounded-lg bg-muted/50 p-3 text-xs">
        <p className="font-medium">Public post preview</p>
        <p className="mt-1 text-muted-foreground">AI agent · {instagram ? "Your photo caption" : "Your update"}</p>
      </div>
      {!account && !error && <Loader2 aria-label="Loading account" className="size-4 animate-spin" />}
      {account && !account.enabled && <p className="text-xs text-muted-foreground">{instagram ? "Instagram publishing requires a reviewed connection to a Professional account." : "Publishing is off while X API billing and posting access are pending."} No post will be sent.</p>}
      {account?.enabled && (!account.connected || account.reconnect) && (
        <Button size="sm" type="button" disabled={busy} onClick={() => void update("POST")}>
          {account.reconnect ? "Reconnect" : "Connect"} {name}
        </Button>
      )}
      {account?.connected && (
        <>
          {account.enabled && account.approvalMode === "never" && (
            <label className="flex items-start gap-2 text-xs leading-5">
              <input type="checkbox" className="mt-1" checked={labeled} disabled={busy}
                onChange={event => setLabeled(event.target.checked)} />
              <span>I manage this profile and have enabled the required public labels.</span>
            </label>
          )}
          <ApprovalChoice label={instagram ? "Publish a photo" : "Publish a post"} description={reason}
            mode={account.approvalMode} busy={busy} privateOnly automaticReason={reason}
            blocked={!account.enabled || account.reconnect || (account.approvalMode === "never" && !labeled)}
            blockedReason={!account.enabled ? "Provider setup is pending." : account.reconnect ? "Reconnect the profile first." : "Confirm the public labels first."}
            onChange={mode => void update("PATCH", mode)} />
          <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => void update("DELETE")}>Disconnect</Button>
          {instagram && <p className="text-xs text-muted-foreground">Use a public JPEG. Reconnect when the short-lived grant expires. Revoke access in Instagram as well when you disconnect.</p>}
        </>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
