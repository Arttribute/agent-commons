"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel, Problem, useLoad } from "@/components/developers/kit";
import { useConsole, useParam, type Project, type Workspace } from "./context";
import { Samples } from "./code";
import { roleName } from "./roles";
import { HandOver } from "./hand-over";
import { MoveProject } from "./move-project";
import { Confirm, Environment, Field, Gate, Id, Page, Tabs, Waiting, day, platform, useAction, when } from "./ui";
import { ProjectForm } from "./workspace-forms";

export function SettingsPage() {
  const { workspace, project, can } = useConsole();
  const [asked, setView] = useParam("view", "project");
  const views = [{ id: "project", label: "Project" }, { id: "workspace", label: "Workspace" }, ...(can("activity.read") ? [{ id: "activity", label: "Activity" }] : [])];
  const view = views.find((item) => item.id === asked)?.id ?? "project";
  return (
    <Page title="Settings" docs="workspaces" width="max-w-3xl" tabs={<Tabs label="Settings" value={view} items={views} onChange={setView} />}>
      {view === "project" ? <Gate>{project && <ProjectSettings key={project.id} project={project} />}</Gate>
        : <Gate need="workspace">{workspace && (view === "activity" ? <Activity key={workspace.id} workspace={workspace} /> : <WorkspaceSettings key={workspace.id} workspace={workspace} />)}</Gate>}
    </Page>
  );
}

const Rows = ({ children }: { children: React.ReactNode }) => <dl className="text-sm [&>div]:flex [&>div]:min-h-10 [&>div]:items-center [&>div]:justify-between [&>div]:gap-6 [&>div]:border-t [&>div]:border-border [&>div:first-child]:border-0 [&_dd]:min-w-0 [&_dt]:shrink-0 [&_dt]:text-muted-foreground">{children}</dl>;

function ProjectSettings({ project }: { project: Project }) {
  const { can, reload, choose, workspace } = useConsole();
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [moving, setMoving] = useParam("move");
  const manage = can("projects.manage");
  const movable = Boolean(workspace?.permissions.includes("projects.manage"));
  return (
    <>
      <Panel title="Project" action={manage && <Button variant="outline" size="sm" className="h-8 rounded-lg bg-white" onClick={() => setEditing(true)}><Pencil strokeWidth={1.75} />Edit</Button>} className="pb-3">
        <Rows>
          <div><dt>Name</dt><dd className="truncate">{project.name}</dd></div>
          <div><dt>Environment</dt><dd><Environment value={project.environment} /></dd></div>
          {project.description && <div><dt>Description</dt><dd className="py-2 text-right">{project.description}</dd></div>}
          <div><dt>Project ID</dt><dd><Id value={project.id} /></dd></div>
          <div><dt>Created</dt><dd>{day(project.createdAt)}</dd></div>
        </Rows>
      </Panel>
      {movable && (
        <Panel title={workspace?.kind === "personal" ? "Share or hand over" : "Move to another workspace"}><div className="flex flex-wrap items-center justify-between gap-4"><p className="max-w-md text-sm leading-6 text-muted-foreground">{workspace?.kind === "personal"
          ? "Move this project to a team workspace to work on it with others, or to make someone else its owner. Its keys stay the same and its app keeps running."
          : "Its keys, files, limits and history go along, and its app keeps running."}</p>
          <Button variant="outline" className="h-9 rounded-lg bg-white" onClick={() => setMoving("1")}>Move project</Button></div></Panel>
      )}
      {manage && <Export projectId={project.id} />}
      {manage && (
        <Panel title="Archive this project"><div className="flex flex-wrap items-center justify-between gap-4"><p className="max-w-md text-sm leading-6 text-muted-foreground">Its keys stop working at once. Files, logs and usage are kept, and you can restore the project later.</p>
          <Button variant="outline" className="h-9 rounded-lg bg-white text-red-700 hover:text-red-700 dark:text-red-400" onClick={() => setClosing(true)}>Archive project</Button></div></Panel>
      )}
      {movable && <MoveProject project={project} open={moving === "1"} onOpenChange={(open) => setMoving(open ? "1" : null)} />}
      <ProjectForm open={editing} onOpenChange={setEditing} project={project} />
      <Confirm open={closing} onOpenChange={setClosing} title={`Archive ${project.name}?`} action="Archive project"
        onConfirm={async () => { await platform("PATCH", `projects/${project.id}`, { status: "archived" }); await reload(); choose({ workspace: workspace!.id }, "/developers/projects"); }}>
        Every app that uses its keys stops working at once.
      </Confirm>
    </>
  );
}

/** Settings, key names and the whole request record, in a file people can keep. */
function Export({ projectId }: { projectId: string }) {
  const { busy, problem, run } = useAction();
  const [said, setSaid] = useState("");
  const download = () => run(async () => {
    setSaid("Collecting records");
    let cursor = "", count = 0;
    const lines: BlobPart[] = [];
    do {
      const response = await fetch(`/api/developers/export?${new URLSearchParams({ projectId, cursor })}`, { cache: "no-store" });
      if (!response.ok) { setSaid(""); throw new Error("The export did not finish. Check your role in this project and try again."); }
      const { data } = await response.json();
      if (!cursor) lines.push(`${JSON.stringify({ format: "commons-project-v1", project: data.project, keys: data.keys })}\n`);
      if (data.events.length) lines.push(`${data.events.map((event: unknown) => JSON.stringify(event)).join("\n")}\n`);
      count += data.events.length;
      setSaid(`Collected ${count.toLocaleString()} requests`);
      cursor = data.next;
    } while (cursor);
    lines.push('{"complete":true}\n');
    const url = URL.createObjectURL(new Blob(lines, { type: "application/x-ndjson" }));
    const link = document.createElement("a");
    link.download = `${projectId}-records.jsonl`;
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setSaid(`Saved ${count.toLocaleString()} requests.`);
  });
  return (
    <Panel title="Take your data with you">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-md text-sm leading-6 text-muted-foreground">Download the project&apos;s settings, key names and permissions, and every request we kept, as JSON lines. Secret keys are left out.</p>
        <Button variant="outline" className="h-9 rounded-lg bg-white" disabled={busy} onClick={() => void download()}>{busy ? <Loader2 className="animate-spin" /> : <Download strokeWidth={1.75} />}Download records</Button>
      </div>
      <p role="status" className="mt-2 text-xs text-muted-foreground">{said}</p>
      {problem && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{problem}</p>}
      <div className="mt-4 border-t border-border pt-4">
        <p className="mb-3 text-sm leading-6 text-muted-foreground">For stored files and spending, use the command line with a read-only key. The export checks each file and keeps its original ID.</p>
        <Samples title="Terminal" samples={[{ id: "cli", label: "Terminal", language: "bash", code: "export AGC_API_KEY=csk_...\nagc storage export ./media\nagc billing project" }]} />
      </div>
    </Panel>
  );
}

function WorkspaceSettings({ workspace }: { workspace: Workspace }) {
  const { can, reload, choose, workspaces } = useConsole();
  const { busy, problem, run } = useAction();
  const [name, setName] = useState(workspace.name);
  const [saved, setSaved] = useState(false);
  const [closing, setClosing] = useState(false);
  const [handing, setHanding] = useParam("handover");
  const owner = workspace.role === "owner" && workspace.kind !== "personal";
  return (
    <>
      <Panel title="Workspace">
        {can("workspace.edit") ? (
          <form className="mb-4 flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); void run(async () => { await platform("PATCH", `workspaces/${workspace.id}`, { name }); await reload(); setSaved(true); }); }}>
            <div className="min-w-0 flex-1"><Field label="Name" htmlFor="workspace-title"><Input id="workspace-title" autoComplete="off" className="h-9 rounded-lg" value={name} maxLength={60} onChange={(event) => { setName(event.target.value); setSaved(false); }} /></Field></div>
            <Button type="submit" className="h-9 rounded-lg" disabled={busy || !name.trim() || name.trim() === workspace.name}>{busy && <Loader2 className="animate-spin" />}Save</Button>
          </form>
        ) : null}
        <p role="status" className="text-xs text-muted-foreground">{saved && name.trim() === workspace.name ? "Saved" : ""}</p>
        {problem && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300">{problem}</p>}
        <Rows>
          {!can("workspace.edit") && <div><dt>Name</dt><dd>{workspace.name}</dd></div>}
          <div><dt>Workspace ID</dt><dd><Id value={workspace.id} /></dd></div>
          <div><dt>Kind</dt><dd>{workspace.kind === "personal" ? "Personal" : "Team"}</dd></div>
          <div><dt>Your role</dt><dd>{roleName(workspace.role)}</dd></div>
          <div><dt>Created</dt><dd>{day(workspace.createdAt)}</dd></div>
        </Rows>
      </Panel>
      {owner && (
        <Panel title="Hand over"><div className="flex flex-wrap items-center justify-between gap-4"><p className="max-w-md text-sm leading-6 text-muted-foreground">Make someone else the owner of this workspace, with its projects, keys, team and billing. You choose what you can still do afterwards.</p>
          <Button variant="outline" className="h-9 rounded-lg bg-white" onClick={() => setHanding("1")}>Hand over</Button></div></Panel>
      )}
      {owner && <HandOver workspace={workspace} open={handing === "1"} onOpenChange={(open) => setHanding(open ? "1" : null)} />}
      {can("workspace.close") && workspace.kind !== "personal" && (
        <Panel title="Close this workspace"><div className="flex flex-wrap items-center justify-between gap-4"><p className="max-w-md text-sm leading-6 text-muted-foreground">Every key stops working, projects are archived and everyone loses access. This cannot be undone here.</p>
          <Button variant="outline" className="h-9 rounded-lg bg-white text-red-700 hover:text-red-700 dark:text-red-400" onClick={() => setClosing(true)}>Close workspace</Button></div></Panel>
      )}
      <Confirm open={closing} onOpenChange={setClosing} title={`Close ${workspace.name}?`} action="Close workspace"
        onConfirm={async () => { await platform("DELETE", `workspaces/${workspace.id}`); await reload(); const home = workspaces.find((space) => space.kind === "personal"); if (home) choose({ workspace: home.id }, "/developers"); }}>
        Every app built on its {workspace.projects === 1 ? "project" : `${workspace.projects} projects`} stops working at once, for everyone. Contact support if you need it back or want an unused balance returned.
      </Confirm>
    </>
  );
}

type Event = { id: string; action: string; target: string | null; detail: Record<string, unknown>; project: string | null; createdAt: string; actor: string; actorEmail: string | null };
const said: Record<string, (event: Event) => string> = {
  "workspace.created": () => "created the workspace",
  "workspace.renamed": (event) => `renamed the workspace to ${event.target}`,
  "workspace.closed": () => "closed the workspace",
  "member.invited": (event) => `invited ${event.target} as ${roleName(String(event.detail.role ?? ""))}`,
  "invite.revoked": (event) => `cancelled the invitation to ${event.target}`,
  "member.joined": (event) => `joined as ${roleName(String(event.detail.role ?? ""))}`,
  "member.role_changed": (event) => `changed the role of ${event.target}${event.detail.to ? ` to ${roleName(String(event.detail.to))}` : ""}`,
  "member.removed": (event) => `removed ${event.target}`,
  "member.left": () => "left the workspace",
  "project.created": (event) => `created the project ${event.target}`,
  "project.updated": (event) => `edited the project ${event.target}`,
  "project.moved_in": (event) => `moved the project ${event.target} here from ${event.detail.from}`,
  "project.moved_out": (event) => `moved the project ${event.target} to ${event.detail.to}`,
  "workspace.handed_over": (event) => `made ${event.target} the owner`,
  "project.archived": (event) => `archived the project ${event.target}`,
  "project.restored": (event) => `restored the project ${event.target}`,
  "key.created": (event) => `created the key ${event.target}`,
  "key.renamed": (event) => `renamed a key to ${event.target}`,
  "key.revoked": (event) => `revoked the key ${event.target}`,
  "key.rotated": (event) => `replaced the key ${event.target}`,
};

function Activity({ workspace }: { workspace: Workspace }) {
  const path = `/api/developers/platform/workspaces/${workspace.id}/activity`;
  const first = useLoad<{ events: Event[]; next: string | null }>(path);
  const [more, setMore] = useState<{ events: Event[]; next: string | null } | null>(null);
  const { busy, problem, run } = useAction();
  useEffect(() => setMore(null), [first.data]);
  if (!first.data) return first.error ? <Problem retry={first.reload}>{first.error}</Problem> : <Waiting />;
  const events = [...first.data.events, ...(more?.events ?? [])];
  const next = more ? more.next : first.data.next;
  return (
    <Panel title="Activity" hint="Changes to people, projects and keys. This record cannot be edited." className="pb-2">
      {!events.length && <p className="py-8 text-center text-sm text-muted-foreground">Nothing has changed yet.</p>}
      <ol className="-mx-5">{events.map((event) => (
        <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 border-t border-border px-5 py-2.5 text-sm">
          <span className="min-w-0"><span className="font-medium" title={event.actorEmail ?? undefined}>{event.actor}</span> {said[event.action]?.(event) ?? event.action}{event.project && !event.action.startsWith("project.") && <span className="text-muted-foreground"> in {event.project}</span>}</span>
          <time dateTime={event.createdAt} className="text-xs text-muted-foreground">{when(event.createdAt)}</time>
        </li>
      ))}</ol>
      {problem && <p role="alert" className="py-2 text-sm text-red-700 dark:text-red-300">{problem}</p>}
      {next && <div className="flex justify-center py-3"><Button variant="outline" className="h-9 rounded-lg bg-white" disabled={busy} onClick={() => void run(async () => {
        const page = await platform<{ events: Event[]; next: string | null }>("GET", `workspaces/${workspace.id}/activity?before=${next}`);
        setMore({ events: [...(more?.events ?? []), ...page.events], next: page.next });
      })}>{busy && <Loader2 className="animate-spin" />}Load older activity</Button></div>}
    </Panel>
  );
}
