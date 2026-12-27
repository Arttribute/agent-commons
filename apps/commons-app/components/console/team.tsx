"use client";

import { useEffect, useState } from "react";
import { Loader2, MoreHorizontal, Plus, Users } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Problem, useLoad } from "@/components/developers/kit";
import { cn } from "@/lib/utils";
import { useConsole, useParam, type Workspace } from "./context";
import { HandOver } from "./hand-over";
import { Pick } from "./pick";
import { RolesDrawer, roleName, roles, type Role } from "./roles";
import { Confirm, CopyButton, Drawer, Empty, Field, Gate, Page, Status, Table, Tag, Waiting, ago, day, platform, useAction } from "./ui";
import { NewWorkspace } from "./workspace-forms";

type Member = { userId: string; name: string | null; email: string; image: string | null; role: Role; joinedAt: string; keys: number; you: boolean };
type Invite = { id: string; email: string; role: Role; sentAt: string; expiresAt: string; expired: boolean; invitedBy: string | null };
type Sent = Invite & { link: string; emailed: boolean };
type People = { members: Member[]; invites: Invite[] };

export function Team() {
  const { workspace } = useConsole();
  if (!workspace) return <Page title="Team" docs="roles"><Gate need="workspace">{null}</Gate></Page>;
  return workspace.kind === "personal" ? <Personal /> : <Members key={workspace.id} workspace={workspace} />;
}

function Personal() {
  const [open, setOpen] = useState(false);
  const [showing, setShowing] = useState(false);
  return (
    <Page title="Team" docs="roles">
      <Empty icon={Users} title="This is your personal workspace" action={<div className="flex flex-wrap justify-center gap-2"><Button className="h-9 rounded-lg" onClick={() => setOpen(true)}><Plus strokeWidth={1.75} />New team workspace</Button><Button variant="outline" className="h-9 rounded-lg bg-white" onClick={() => setShowing(true)}>See the roles</Button></div>}>
        To work with other people, create a team workspace. It has its own projects, balance, agents and files, and everyone gets a role.
      </Empty>
      <NewWorkspace open={open} onOpenChange={setOpen} />
      <RolesDrawer open={showing} onOpenChange={setShowing} />
    </Page>
  );
}

function Members({ workspace }: { workspace: Workspace }) {
  const { can, reload, choose, workspaces } = useConsole();
  const people = useLoad<People>(`/api/developers/platform/workspaces/${workspace.id}/members`);
  const [asked, setAsked] = useParam("invite");
  const [roleHelp, setRoleHelp] = useState(false);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [keep, setKeep] = useState(false);
  const [heir, setHeir] = useState<Member | null>(null);
  const { busy, problem, run } = useAction();
  const manage = can("members.manage");
  const owner = workspace.role === "owner";
  const base = `workspaces/${workspace.id}`;
  const owners = people.data?.members.filter((member) => member.role === "owner").length ?? 0;
  const setRole = (member: Member, role: Role) => void run(async () => {
    people.setData(await platform<People>("PATCH", `${base}/members/${member.userId}`, { role }));
    if (member.you) await reload();
  });
  // An admin runs the team, and only an owner decides who owns it.
  const mayChange = (member: Member) => manage && (owner || member.role !== "owner") && !(member.role === "owner" && owners === 1);

  return (
    <Page title="Team" docs="roles" hint="Everyone here shares this workspace's projects. What each person can do follows from their role."
      actions={<><Button variant="outline" className="h-9 rounded-lg bg-white" onClick={() => setRoleHelp(true)}>Roles</Button>{manage && <Button className="h-9 rounded-lg" onClick={() => setAsked("1")}><Plus strokeWidth={1.75} />Invite people</Button>}</>}>
      {problem && <Problem>{problem}</Problem>}
      {people.error && <Problem retry={people.reload}>{people.error}</Problem>}
      {!people.data ? !people.error && <Waiting rows={2} /> : (
        <>
          <Table label="People" min="44rem" head={["Person", "Role", "Active keys", "Joined", { label: "Actions", hide: true }]}>
            {people.data.members.map((member) => (
              <tr key={member.userId}>
                <td><span className="flex items-center gap-3"><Avatar className="h-7 w-7"><AvatarImage src={member.image ?? undefined} alt="" /><AvatarFallback className="text-xs">{(member.name ?? member.email)[0]?.toUpperCase()}</AvatarFallback></Avatar>
                  <span className="min-w-0"><span className="flex items-center gap-2"><span className="truncate font-medium">{member.name ?? member.email}</span>{member.you && <Tag>You</Tag>}</span><span className="block truncate text-xs text-muted-foreground">{member.email}</span></span></span></td>
                <td>{mayChange(member)
                  ? <Pick label={`Role of ${member.name ?? member.email}`} value={member.role} disabled={busy} onChange={(role) => setRole(member, role)} options={roles.filter((role) => owner || role.id !== "owner")} className="h-8 w-28 text-sm" />
                  : <span className="pl-1">{roleName(member.role)}</span>}</td>
                <td className="tabular-nums text-muted-foreground">{member.keys || "–"}</td>
                <td className="whitespace-nowrap text-muted-foreground">{day(member.joinedAt)}</td>
                <td className="w-12 text-right">{(member.you ? !(member.role === "owner" && owners === 1) : mayChange(member)) && (
                  <RowMenu label={`Actions for ${member.name ?? member.email}`}>{owner && !member.you && <DropdownMenuItem onSelect={() => setHeir(member)}>Hand over to them</DropdownMenuItem>}<DropdownMenuItem className="text-red-700 focus:text-red-700 dark:text-red-400" onSelect={() => { setKeep(member.you); setRemoving(member); }}>{member.you ? "Leave workspace" : "Remove from workspace"}</DropdownMenuItem></RowMenu>
                )}</td>
              </tr>
            ))}
          </Table>
          {people.data.invites.length > 0 && (
            <section><h2 className="mb-3 text-sm font-medium">Waiting to join</h2>
              <Table label="Invitations" min="40rem" head={["Email", "Role", "Status", "Invited by", { label: "Actions", hide: true }]}>
                {people.data.invites.map((invite) => (
                  <tr key={invite.id}><td className="font-medium">{invite.email}</td><td>{roleName(invite.role)}</td>
                    <td><Status tone={invite.expired ? "off" : "warn"}>{invite.expired ? "Expired" : `Sent ${ago(invite.sentAt).toLowerCase()}`}</Status></td><td className="text-muted-foreground">{invite.invitedBy ?? "–"}</td>
                    <td className="w-12 text-right"><RowMenu label={`Actions for ${invite.email}`} disabled={busy}>
                      <DropdownMenuItem onSelect={() => void run(async () => { setSent([await platform<Sent>("POST", `${base}/invites/${invite.id}/resend`)]); await people.reload(); })}>Send again</DropdownMenuItem>
                      <DropdownMenuItem className="text-red-700 focus:text-red-700 dark:text-red-400" onSelect={() => void run(async () => { await platform("DELETE", `${base}/invites/${invite.id}`); await people.reload(); })}>Cancel invitation</DropdownMenuItem>
                    </RowMenu></td></tr>
                ))}
              </Table></section>
          )}
        </>
      )}
      <InvitePeople open={asked === "1" && manage} workspace={workspace} onOpenChange={(open) => { if (!open) setAsked(null); }} showRoles={() => setRoleHelp(true)}
        onSent={(invites) => { setAsked(null); setSent(invites); void people.reload(); }} />
      <Drawer open={Boolean(sent)} onOpenChange={(open) => { if (!open) setSent(null); }} title={sent?.length === 1 ? "Invitation sent" : "Invitations sent"} footer={<Button className="h-9 rounded-lg" onClick={() => setSent(null)}>Done</Button>}>
        <p className="mb-4 text-sm leading-6 text-muted-foreground">Each link works for 7 days, and only for the address it was made for. You can also send it yourself.</p>
        <ul className="space-y-3">{sent?.map((invite) => (
          <li key={invite.id} className="rounded-lg border border-border p-3"><p className="flex items-center justify-between gap-3 text-sm"><span className="truncate font-medium">{invite.email}</span><span className="text-xs text-muted-foreground">{roleName(invite.role)}</span></p>
            <p className="mt-1 text-xs text-muted-foreground">{invite.emailed ? "We emailed the invitation." : "The email could not be sent, so share the link below."}</p>
            <div className="mt-2 flex items-center gap-2 rounded-md bg-muted py-1 pl-2.5 pr-1"><code className="min-w-0 flex-1 truncate text-xs">{invite.link}</code><CopyButton value={invite.link} label="Copy link" text="Copy" /></div></li>
        ))}</ul>
      </Drawer>
      <RolesDrawer open={roleHelp} onOpenChange={setRoleHelp} />
      {owner && <HandOver workspace={workspace} open={Boolean(heir)} to={heir?.userId} onOpenChange={(open) => { if (!open) setHeir(null); }} onDone={() => void people.reload()} />}
      <Confirm open={Boolean(removing)} onOpenChange={(open) => { if (!open) setRemoving(null); }} action={removing?.you ? "Leave" : "Remove"}
        title={removing?.you ? `Leave ${workspace.name}?` : `Remove ${removing?.name ?? removing?.email ?? "this person"}?`}
        onConfirm={async () => {
          await platform("DELETE", `${base}/members/${removing!.userId}${keep ? "?keepKeys=true" : ""}`);
          if (removing!.you) { await reload(); const home = workspaces.find((space) => space.kind === "personal"); if (home) choose({ workspace: home.id }, "/developers"); }
          else await people.reload();
        }}>
        <p>{removing?.you ? "You lose access at once. Someone has to invite you again to come back." : "They lose access at once. Projects and agents they made stay in the workspace."}</p>
        {Boolean(removing?.keys) && (
          <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-foreground"><Checkbox className="mt-1" checked={keep} onCheckedChange={(on) => setKeep(on === true)} />
            <span>Keep {removing!.you ? "your" : "their"} {removing!.keys === 1 ? "API key" : `${removing!.keys} API keys`} working<span className="block text-xs leading-5 text-muted-foreground">{removing!.you ? `Live apps may use ${removing!.keys === 1 ? "it" : "them"}. The team can replace ${removing!.keys === 1 ? "it" : "them"} without a break.` : `Only if a live app uses ${removing!.keys === 1 ? "it" : "them"}. Replace ${removing!.keys === 1 ? "it" : "them"} soon, because they may have a copy.`}</span></span></label>
        )}
      </Confirm>
    </Page>
  );
}

function RowMenu({ label, disabled, children }: { label: string; disabled?: boolean; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" disabled={disabled} aria-label={label} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><MoreHorizontal className="h-4 w-4" strokeWidth={1.75} /></button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rounded-lg">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

function InvitePeople({ open, onOpenChange, onSent, workspace, showRoles }: {
  open: boolean; onOpenChange: (open: boolean) => void; onSent: (invites: Sent[]) => void; workspace: Workspace; showRoles: () => void;
}) {
  const { busy, problem, run, setProblem, clear } = useAction();
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<Role>("member");
  useEffect(() => { if (open) { setEmails(""); setRole("member"); clear(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = Array.from(new Set(emails.split(/[\s,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean)));
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Invite people" description={`To ${workspace.name}`} docs="invite"
      footer={<><Button variant="ghost" className="h-9 rounded-lg" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button form="invite" type="submit" className="h-9 rounded-lg" disabled={busy || !list.length}>{busy && <Loader2 className="animate-spin" />}{list.length > 1 ? `Send ${list.length} invitations` : "Send invitation"}</Button></>}>
      <form id="invite" className="space-y-6" onSubmit={(event) => {
        event.preventDefault();
        if (list.length > 20) return setProblem("Invite up to 20 people at a time.");
        void run(async () => {
          const sent: Sent[] = [];
          for (const email of list) {
            try {
              sent.push(await platform<Sent>("POST", `workspaces/${workspace.id}/invites`, { email, role }));
            } catch (cause) {
              // Keep the ones still to send, so nobody has to type them again.
              setEmails(list.slice(sent.length).join(", "));
              throw new Error(`${email}: ${cause instanceof Error ? cause.message : "not sent"}${sent.length ? ` ${sent.length} of ${list.length} were sent.` : ""}`);
            }
          }
          onSent(sent);
        });
      }}>
        <Field label="Email addresses" htmlFor="invite-emails" note="Separate several with commas or spaces.">
          <Input id="invite-emails" autoFocus autoComplete="off" inputMode="email" className="h-9 rounded-lg" value={emails} placeholder="name@company.com" onChange={(event) => setEmails(event.target.value)} />
        </Field>
        <fieldset><legend className="mb-2 flex w-full items-center justify-between text-sm">Role<button type="button" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={showRoles}>Compare roles</button></legend>
          <div className="space-y-2">{(workspace.role === "owner" ? [...roles.slice(1), roles[0]] : roles.slice(1)).map((item) => (
            <label key={item.id} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", role === item.id ? "border-foreground bg-accent/60" : "border-border hover:bg-accent/40")}>
              <input type="radio" name="role" className="mt-1 accent-stone-900 dark:accent-stone-200" checked={role === item.id} onChange={() => setRole(item.id)} />
              <span className="text-sm">{item.label}<span className="block text-xs leading-5 text-muted-foreground">{item.text}</span></span></label>
          ))}</div></fieldset>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </form>
    </Drawer>
  );
}
