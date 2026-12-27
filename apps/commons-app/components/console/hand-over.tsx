"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { DeveloperBalance } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { money, send, useLoad } from "@/components/developers/kit";
import { cn } from "@/lib/utils";
import { ConsoleLink, useConsole, type Workspace } from "./context";
import { Pick } from "./pick";
import { roleName, type Role } from "./roles";
import { Drawer, Field, Waiting, platform, useAction } from "./ui";

type Person = { userId: string; name: string | null; email: string; image: string | null; role: Role; keys: number; you: boolean };
const after = [
  { id: "admin", label: "An admin. You can still help with everything" }, { id: "member", label: "A member. You can build" },
  { id: "viewer", label: "A viewer. You can look" }, { id: "leave", label: "Gone. You leave the workspace" },
] as const;

/** Gives the workspace, with everything in it, to someone who is already there. */
export function HandOver({ workspace, open, onOpenChange, to, onDone }: {
  workspace: Workspace; open: boolean; onOpenChange: (open: boolean) => void; to?: string; onDone?: () => void;
}) {
  const { reload, choose, workspaces } = useConsole();
  const { busy, problem, run, clear } = useAction();
  const people = useLoad<{ members: Person[] }>(open ? `/api/developers/platform/workspaces/${workspace.id}/members` : null);
  const account = `/api/developers/balance?workspaceId=${encodeURIComponent(workspace.id)}`;
  const balance = useLoad<DeveloperBalance>(open ? account : null);
  const [picked, setPicked] = useState("");
  const [then, setThen] = useState<(typeof after)[number]["id"]>("admin");
  const [forget, setForget] = useState(true);
  useEffect(() => { if (open) { setPicked(to ?? ""); setThen("admin"); setForget(true); clear(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = people.data?.members.filter((person) => !person.you) ?? [];
  const next = others.find((person) => person.userId === picked) ?? (others.length === 1 ? others[0] : undefined);
  const me = people.data?.members.find((person) => person.you);
  const first = next?.name?.split(" ")[0] ?? next?.email ?? "the new owner";
  const card = balance.data?.card;

  const hand = () => run(async () => {
    // Money first. If that fails nothing else has changed, and it can be tried again.
    if (card && forget) await send(account, "DELETE");
    if (balance.data?.receiptsTo) await send(account, "PATCH", { email: next!.email });
    await platform("POST", `workspaces/${workspace.id}/handover`, { userId: next!.userId, role: then === "leave" ? "viewer" : then });
    if (then === "leave") await platform("DELETE", `workspaces/${workspace.id}/members/${me!.userId}?keepKeys=true`);
    await reload();
    onOpenChange(false);
    const home = workspaces.find((space) => space.kind === "personal");
    if (then === "leave" && home) choose({ workspace: home.id }, "/developers");
    else onDone?.();
  });

  return (
    <Drawer open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }} title="Hand over" description={workspace.name} docs="handOver"
      footer={<><Button variant="ghost" className="h-9 rounded-lg" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button className="h-9 rounded-lg" disabled={busy || !next || !balance.data} onClick={() => void hand()}>{busy && <Loader2 className="animate-spin" />}Hand over</Button></>}>
      {!people.data ? (people.error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{people.error}</p> : <Waiting rows={2} />) : !others.length ? (
        <div className="space-y-4 text-sm leading-6"><p className="text-muted-foreground">You are the only person here. Invite the next owner first. Once they have joined, come back and hand it over.</p>
          <Button asChild variant="outline" className="h-9 rounded-lg bg-white"><ConsoleLink href="/developers/team?invite=1">Invite someone</ConsoleLink></Button></div>
      ) : (
        <div className="space-y-6">
          <fieldset><legend className="mb-2 text-sm">Next owner</legend>
            <div className="space-y-2">{others.map((person) => (
              <label key={person.userId} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", next?.userId === person.userId ? "border-foreground bg-accent/60" : "border-border hover:bg-accent/40")}>
                <input type="radio" name="next-owner" className="accent-stone-900 dark:accent-stone-200" checked={next?.userId === person.userId} onChange={() => setPicked(person.userId)} />
                <Avatar className="h-7 w-7"><AvatarImage src={person.image ?? undefined} alt="" /><AvatarFallback className="text-xs">{(person.name ?? person.email)[0]?.toUpperCase()}</AvatarFallback></Avatar>
                <span className="min-w-0 flex-1 text-sm"><span className="block truncate">{person.name ?? person.email}</span><span className="block truncate text-xs text-muted-foreground">{person.email}</span></span>
                <span className="text-xs text-muted-foreground">{roleName(person.role)}</span>
              </label>
            ))}</div></fieldset>
          <Field label="After that, you are" htmlFor="after-handover"><Pick id="after-handover" label="After that, you are" value={then} onChange={setThen} options={after} className="w-full" /></Field>
          <section><h3 className="mb-1.5 text-sm font-medium">What happens</h3>
            <ul className="space-y-1.5 text-sm leading-6 text-muted-foreground">
              <li>{workspace.projects === 1 ? "The project" : `All ${workspace.projects} projects`} and {workspace.projects === 1 ? "its app" : "their apps"} keep running.</li>
              {Boolean(me?.keys) && <li>{me!.keys === 1 ? "The API key you made keeps working" : `The ${me!.keys} API keys you made keep working`}. {first} can replace {me!.keys === 1 ? "it" : "each one"} without a break.</li>}
              {balance.data && balance.data.balanceUsd > 0 && <li>The balance of {money(balance.data.balanceUsd)} stays with the workspace.</li>}
              {balance.data?.receiptsTo && <li>Receipts go to {next?.email ?? "the new owner"}.</li>}
            </ul>
            {card && <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm"><Checkbox className="mt-1" checked={forget} onCheckedChange={(on) => setForget(on === true)} />
              <span>Remove the saved card ending {card.last4}<span className="block text-xs leading-5 text-muted-foreground">{forget ? (balance.data!.autoTopup.enabled ? `Automatic top-ups stop until ${first} adds a card.` : "It can no longer be charged.") : "It can still be charged for this workspace."}</span></span></label>}
            {balance.error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{balance.error}</p>}
          </section>
        </div>
      )}
      {problem && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{problem}</p>}
    </Drawer>
  );
}
