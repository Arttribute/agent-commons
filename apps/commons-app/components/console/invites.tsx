"use client";

import { useState } from "react";
import { Loader2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConsole } from "./context";
import { platform, useAction } from "./ui";

/** Someone invited this person to a team, and they have not answered yet. */
export function InviteBanner() {
  const { invites, reload, choose } = useConsole();
  const { busy, problem, run } = useAction();
  const [hidden, setHidden] = useState<string[]>([]);
  const invite = invites.find((item) => !hidden.includes(item.id));
  if (!invite) return null;
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-white px-4 py-2.5 text-sm sm:px-8">
      <Users className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      <p className="min-w-0 flex-1">{problem ?? <>{invite.invitedBy ?? "A teammate"} invited you to join <span className="font-medium">{invite.workspace}</span>.</>}</p>
      <Button size="sm" className="h-8 rounded-lg" disabled={busy} onClick={() => void run(async () => {
        const joined = await platform<{ id: string }>("POST", "invites/accept", { inviteId: invite.id });
        await reload();
        choose({ workspace: joined.id }, "/developers");
      })}>{busy && <Loader2 className="animate-spin" />}Join</Button>
      <button type="button" aria-label="Not now" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent" onClick={() => setHidden([...hidden, invite.id])}><X className="h-4 w-4" strokeWidth={1.75} /></button>
    </div>
  );
}
