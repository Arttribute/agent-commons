"use client";

import { useState } from "react";
import { Archive, FolderClosed, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { compact, useLoad } from "@/components/developers/kit";
import { ConsoleLink, useConsole, useParam, type Project, type Workspace } from "./context";
import { percent } from "./stats";
import { Empty, Environment, Gate, Page, Table, Tag, ago, day, platform, useAction } from "./ui";
import { ProjectForm } from "./workspace-forms";

export function Projects() {
  const { workspace } = useConsole();
  return workspace ? <List key={workspace.id} workspace={workspace} /> : <Page title="Projects" docs="projects"><Gate need="workspace">{null}</Gate></Page>;
}

function List({ workspace }: { workspace: Workspace }) {
  const { projects, project: open, choose, can, reload } = useConsole();
  const [asked, setAsked] = useParam("new");
  const traffic = useLoad<{ projectId: string; requests: number; errors: number; lastAt: string }[]>(`/api/developers/platform/workspaces/${workspace.id}/traffic`);
  const { busy, problem, run } = useAction();
  const [showing, setShowing] = useState(false);
  const mine = projects.filter((item) => item.workspaceId === workspace.id);
  const active = mine.filter((item) => item.status === "active");
  const archived = mine.filter((item) => item.status !== "active");
  const create = can("projects.create") && <Button className="h-9 rounded-lg" onClick={() => setAsked("1")}><Plus strokeWidth={1.75} />New project</Button>;
  const line = (id: string) => traffic.data?.find((row) => row.projectId === id);
  return (
    <Page title="Projects" docs="projects" hint="One project for each app and environment. Each has its own keys, limits, files and logs." actions={active.length > 0 && create}>
      {!active.length ? (
        <Empty icon={FolderClosed} title={`No projects in ${workspace.name}`} action={create}>{can("projects.create") ? "Create one for your app. It holds the keys, limits and logs." : "Ask an owner or admin to create one."}</Empty>
      ) : (
        <Table label="Projects" min="42rem" head={["Project", "Environment", { label: "Requests, 7 days", right: true }, { label: "Failed", right: true }, "Last used", { label: "Actions", hide: true }]}>
          {active.map((item) => {
            const row = line(item.id);
            return (
              <tr key={item.id} className="cursor-pointer transition-colors hover:bg-accent/40" onClick={() => choose({ project: item.id }, "/developers")}>
                <td className="max-w-72"><span className="flex items-center gap-2"><ConsoleLink href="/developers" extra={{ project: item.id }} className="truncate font-medium hover:underline" onClick={(event) => event.stopPropagation()}>{item.name}</ConsoleLink>{item.id === open?.id && <Tag>Open</Tag>}</span>
                  {item.description && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.description}</span>}</td>
                <td><Environment value={item.environment} /></td>
                <td className="text-right tabular-nums">{row ? compact(row.requests) : "–"}</td>
                <td className="text-right tabular-nums text-muted-foreground">{row?.requests ? percent(row.errors / row.requests) : "–"}</td>
                <td className="whitespace-nowrap text-muted-foreground">{ago(row?.lastAt, "–")}</td>
                <td className="w-40 whitespace-nowrap text-right">
                  {workspace.permissions.includes("projects.manage") && <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg"><ConsoleLink href="/developers/settings" extra={{ project: item.id, move: "1" }} aria-label={`Move ${item.name} to another workspace`} onClick={(event) => event.stopPropagation()}>Move</ConsoleLink></Button>}
                  <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg"><ConsoleLink href="/developers/settings" extra={{ project: item.id }} aria-label={`Settings of ${item.name}`} onClick={(event) => event.stopPropagation()}>Settings</ConsoleLink></Button></td>
              </tr>
            );
          })}
        </Table>
      )}
      {archived.length > 0 && (
        <div>
          <button type="button" aria-expanded={showing} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => setShowing(!showing)}><Archive className="h-4 w-4" strokeWidth={1.75} />Archived ({archived.length})</button>
          {problem && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{problem}</p>}
          {showing && <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-white shadow-card">{archived.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm"><span className="min-w-0"><span className="block truncate">{item.name}</span><span className="text-xs text-muted-foreground">Created {day(item.createdAt)}</span></span>
              {(can("projects.manage") || item.mine) && <Button variant="outline" size="sm" className="h-8 rounded-lg bg-white" disabled={busy} onClick={() => void run(async () => { await platform("PATCH", `projects/${item.id}`, { status: "active" }); await reload(); })}>Restore</Button>}</li>
          ))}</ul>}
        </div>
      )}
      <ProjectForm open={asked === "1"} onOpenChange={(value) => { if (!value) setAsked(null); }} onSaved={(project: Project) => choose({ project: project.id }, "/developers/start")} />
    </Page>
  );
}
