"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import type { ProjectMove } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { compact, money } from "@/components/developers/kit";
import { useConsole, type Project, type Workspace } from "./context";
import { Pick } from "./pick";
import { Drawer, Field, Waiting, bytes, platform, useAction } from "./ui";

const NEW = "new";
const many = (count: number, one: string, more = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** Takes a live project to another workspace. The app that uses it never stops. */
export function MoveProject({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { workspaces, workspace, reload, choose } = useConsole();
  const others = workspaces.filter((space) => space.id !== project.workspaceId);
  const targets = others.filter((space) => space.permissions.includes("projects.manage"));
  const closed = others.filter((space) => !targets.includes(space));
  const { busy, problem, run, clear, setProblem } = useAction();
  const [to, setTo] = useState(NEW);
  const [name, setName] = useState("");
  const [target, setTarget] = useState<{ id: string; name: string; kind?: string } | null>(null);
  const [plan, setPlan] = useState<ProjectMove | null>(null);
  const [agents, setAgents] = useState<string[]>([]);
  const [anyway, setAnyway] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTo(targets.find((space) => space.kind !== "personal")?.id ?? NEW); setName(project.name); setTarget(null); setPlan(null); setAnyway(false); setDone(false); clear();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const look = useCallback((id: string) => platform<ProjectMove>("GET", `projects/${project.id}/move?workspaceId=${encodeURIComponent(id)}`), [project.id]);
  // Credits buy fewer models and fewer calls at once, so they do not count.
  const pays = Boolean(plan && plan.pays.balanceUsd > 0);
  // Money is added in another tab, so look again when the person comes back.
  useEffect(() => {
    if (!target || !plan || pays || done) return;
    const again = () => void look(target.id).then(setPlan, () => {});
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [target, plan, pays, done, look]);

  const next = () => run(async () => {
    const space = to === NEW ? await platform<Workspace>("POST", "workspaces", { name }) : targets.find((item) => item.id === to)!;
    // From here on it exists, so going back must not make a second one.
    setTo(space.id);
    if (to === NEW) await reload();
    setTarget(space);
    try {
      const found = await look(space.id);
      setPlan(found);
      // An agent another project depends on stays unless someone decides otherwise.
      setAgents(found.agents.filter((agent) => !agent.others).map((agent) => agent.agentId));
    } catch (cause) {
      setTarget(null);
      throw cause;
    }
  });
  const move = () => run(async () => {
    await platform("POST", `projects/${project.id}/move`, { workspaceId: target!.id, agentIds: agents });
    setDone(true);
    await reload();
  });
  const chosen = targets.find((space) => space.id === to);
  const close = () => { onOpenChange(false); if (done) choose({ project: project.id }, "/developers/settings"); };

  return (
    <Drawer open={open} onOpenChange={(value) => { if (!value && !busy) close(); }} title={done ? "Project moved" : "Move project"}
      description={done ? undefined : project.name} docs={done ? undefined : "move"}
      footer={done ? <>
        <Button variant="ghost" className="h-9 rounded-lg" onClick={close}>Done</Button>
        {target?.kind !== "personal" && <Button className="h-9 rounded-lg" onClick={() => { onOpenChange(false); choose({ workspace: target!.id }, "/developers/team?invite=1"); }}>Invite people</Button>}
      </> : target ? <>
        <Button variant="ghost" className="h-9 rounded-lg" disabled={busy} onClick={() => { setTarget(null); setPlan(null); setProblem(null); }}>Back</Button>
        <Button className="h-9 rounded-lg" disabled={busy || !plan || (!pays && !anyway)} onClick={() => void move()}>{busy && <Loader2 className="animate-spin" />}Move project</Button>
      </> : <>
        <Button variant="ghost" className="h-9 rounded-lg" onClick={close}>Cancel</Button>
        <Button form="move-to" type="submit" className="h-9 rounded-lg" disabled={busy || (to === NEW && !name.trim())}>{busy && <Loader2 className="animate-spin" />}Continue</Button>
      </>}>
      {done ? (
        <div className="space-y-3 text-sm leading-6">
          <p><span className="font-medium">{project.name}</span> now belongs to <span className="font-medium">{target?.name}</span>. Its keys are the same, and its app is still running.</p>
          {target?.kind !== "personal" && <p className="text-muted-foreground">To hand it to someone, invite them as an owner. When they are ready, open Settings, then Workspace, and choose Hand over.</p>}
        </div>
      ) : target ? (plan ? <Plan plan={plan} pays={pays} agents={agents} setAgents={setAgents} anyway={anyway} setAnyway={setAnyway} /> : <Waiting rows={3} />) : (
        <form id="move-to" className="space-y-5" onSubmit={(event) => { event.preventDefault(); void next(); }}>
          <p className="text-sm leading-6 text-muted-foreground">
            {workspace?.kind === "personal" ? "In a personal workspace, only you can use and pay for a project. In a team workspace it can have several people, its own balance and a new owner." : "Its new workspace pays for it and decides who can use it."}
          </p>
          <Field label="Move to" htmlFor="move-workspace" docs="move" hint="Any workspace where you are an owner or admin. To move it to someone else's team, ask them to invite you as an admin first.">
            <Pick id="move-workspace" label="Move to" value={to} onChange={setTo} className="w-full" options={[...targets.map((space) => ({ id: space.id, label: space.kind === "personal" ? `${space.name} (personal)` : space.name })), { id: NEW, label: "A new team workspace" }]} />
          </Field>
          {closed.length > 0 && <p className="text-xs leading-5 text-muted-foreground">Not listed: {closed.map((space) => space.name).join(", ")}. You need to be an owner or admin there.</p>}
          {chosen?.kind === "personal" && <p className="text-xs leading-5 text-muted-foreground">Everyone else loses access to the project, and you pay for it. Its keys keep working and can reach your own agents, so replace any key that someone else has.</p>}
          {chosen && chosen.kind !== "personal" && Boolean(chosen.projects) && <p className="text-xs leading-5 text-muted-foreground">It already holds other projects. To hand over only this one, give it a workspace of its own.</p>}
          {to === NEW && <Field label="Workspace name" htmlFor="move-name" note="The company or team that will own it.">
            <Input id="move-name" autoComplete="off" className="h-9 rounded-lg" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} /></Field>}
        </form>
      )}
      {problem && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{problem}</p>}
    </Drawer>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section><h3 className="mb-1.5 text-sm font-medium">{title}</h3><div className="space-y-1 text-sm leading-6 text-muted-foreground">{children}</div></section>;

function Plan({ plan, pays, agents, setAgents, anyway, setAnyway }: {
  plan: ProjectMove; pays: boolean; agents: string[]; setAgents: (ids: string[]) => void; anyway: boolean; setAnyway: (on: boolean) => void;
}) {
  const { now, after } = plan.limits;
  return (
    <div className="space-y-6">
      <p className="text-sm">From <span className="font-medium">{plan.from.name}</span> to <span className="font-medium">{plan.to.name}</span></p>
      <Part title="Goes along">
        <p>{plan.keys ? `${many(plan.keys, "API key")}. ${plan.keys === 1 ? "It stays" : "They stay"} the same, so your app needs no change.` : "No API keys yet."}</p>
        {plan.files.count > 0 && <p>{many(plan.files.count, "file")}, {bytes(plan.files.bytes)}.</p>}
        <p>Limits, budget, logs and usage history.</p>
      </Part>
      {plan.agents.length > 0 && (
        <fieldset><legend className="mb-2 text-sm font-medium">Agents this project runs</legend>
          <ul className="divide-y divide-border rounded-lg border border-border">{plan.agents.map((agent) => {
            const on = agents.includes(agent.agentId);
            const notes = [
              `${compact(agent.calls)} ${agent.calls === 1 ? "call" : "calls"} in 90 days`,
              agent.wallet && "its wallet goes along",
              agent.skills + agent.tools > 0 && `${[agent.skills && many(agent.skills, "skill"), agent.tools && many(agent.tools, "tool")].filter(Boolean).join(" and ")} of yours stay with you`,
            ].filter(Boolean).join(", ");
            return (
              <li key={agent.agentId}><label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm"><Checkbox className="mt-1" checked={on} onCheckedChange={(value) => setAgents(value === true ? [...agents, agent.agentId] : agents.filter((id) => id !== agent.agentId))} />
                <span className="min-w-0"><span className="block truncate">{agent.name}</span><span className="block text-xs leading-5 text-muted-foreground">{notes}</span>
                  {agent.others > 0 && <span className="block text-xs leading-5 text-amber-700 dark:text-amber-400">{on ? `${many(agent.others, "other project")} of yours will no longer be able to run it.` : `Stays, because ${many(agent.others, "other project")} of yours ${agent.others === 1 ? "runs" : "run"} it too. This project will no longer be able to.`}</span>}
                  {!on && !agent.others && <span className="block text-xs leading-5 text-amber-700 dark:text-amber-400">The project will no longer be able to run it.</span>}</span></label></li>
            );
          })}</ul></fieldset>
      )}
      <Part title="Who pays">
        {plan.pays.balanceUsd > 0 ? <p>{plan.to.name}, from its balance of {money(plan.pays.balanceUsd)}.</p>
          : <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              <p>{plan.pays.credits > 0 ? `${plan.to.name} has credits but no money. Credits cover fewer models and fewer calls at once, so parts of your app may stop.` : `${plan.to.name} has no money yet, so your app would stop answering.`}</p>
              <a href={`/developers/billing?workspace=${encodeURIComponent(plan.to.id)}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 font-medium underline underline-offset-4">Add money first<ExternalLink aria-hidden className="h-3.5 w-3.5" strokeWidth={1.75} /></a>
              <label className="mt-3 flex cursor-pointer items-center gap-2.5"><Checkbox checked={anyway} onCheckedChange={(on) => setAnyway(on === true)} />Move it anyway</label>
            </div>}
        {after.answersAtOnce < now.answersAtOnce && <p>Its limit drops from {now.answersAtOnce} to {after.answersAtOnce} answers at once until the workspace pays from a balance.</p>}
      </Part>
      <Part title="Stays">
        <p>The balance, cards and past bills of {plan.from.name}.</p>
        {plan.leaving > 0 && <p>{many(plan.leaving, "person", "people")} there {plan.leaving === 1 ? "is" : "are"} not in {plan.to.name}, and will lose access to this project.</p>}
      </Part>
    </div>
  );
}
