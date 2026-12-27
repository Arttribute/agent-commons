"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/developers/kit";
import { type Project, type Workspace, useConsole } from "./context";
import { Drawer, Field, platform, useAction } from "./ui";

export function NewWorkspace({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { reload, choose } = useConsole();
  const { busy, problem, run, clear } = useAction();
  const [name, setName] = useState("");
  useEffect(() => { if (open) { setName(""); clear(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="New team workspace"
      description="A place to work with other people. It has its own projects, balance and members." docs="workspaces"
      footer={<>
        <Button variant="ghost" className="h-9 rounded-lg" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button form="new-workspace" type="submit" className="h-9 rounded-lg" disabled={busy || !name.trim()}>{busy && <Loader2 className="animate-spin" />}Create workspace</Button>
      </>}>
      <form id="new-workspace" className="space-y-5" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const made = await platform<Workspace>("POST", "workspaces", { name });
          await reload();
          onOpenChange(false);
          choose({ workspace: made.id }, "/developers/team");
        });
      }}>
        <Field label="Name" htmlFor="workspace-name" note="Your company or team. Everyone you invite sees it.">
          <Input id="workspace-name" autoFocus autoComplete="off" className="h-9 rounded-lg" value={name} maxLength={60} placeholder="Acme" onChange={(event) => setName(event.target.value)} />
        </Field>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </form>
    </Drawer>
  );
}

const environments = [
  { id: "development", label: "Development" }, { id: "staging", label: "Staging" }, { id: "production", label: "Production" },
] as const;

/** Creates a project, or edits one that exists. */
export function ProjectForm({ open, onOpenChange, project, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; project?: Project; onSaved?: (project: Project) => void;
}) {
  const { workspace, reload } = useConsole();
  const { busy, problem, run, clear } = useAction();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [environment, setEnvironment] = useState<Project["environment"]>("development");
  useEffect(() => {
    if (!open) return;
    setName(project?.name ?? "");
    setDescription(project?.description ?? "");
    setEnvironment(project?.environment ?? "development");
    clear();
  }, [open, project]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={project ? "Edit project" : "New project"}
      description={project ? undefined : `Keys, limits and logs for one app in ${workspace?.name ?? "this workspace"}.`}
      footer={<>
        <Button variant="ghost" className="h-9 rounded-lg" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button form="project-form" type="submit" className="h-9 rounded-lg" disabled={busy || !name.trim()}>{busy && <Loader2 className="animate-spin" />}{project ? "Save" : "Create project"}</Button>
      </>}>
      <form id="project-form" className="space-y-5" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const body = { name, description, environment };
          const saved = project
            ? await platform<Project>("PATCH", `projects/${project.id}`, body)
            : await platform<Project>("POST", "projects", { ...body, workspaceId: workspace?.id });
          await reload();
          onOpenChange(false);
          onSaved?.(saved);
        });
      }}>
        <Field label="Name" htmlFor="project-name">
          <Input id="project-name" autoFocus autoComplete="off" className="h-9 rounded-lg" value={name} maxLength={80} placeholder="Support assistant" onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Environment" docs="projects" hint="Use separate projects for testing and for real users, so a test can never use up the limits or budget of your live app.">
          <Segmented label="Environment" value={environment} onChange={setEnvironment} options={[...environments]} />
        </Field>
        <Field label="Description" htmlFor="project-description" note="Optional">
          <Input id="project-description" autoComplete="off" className="h-9 rounded-lg" value={description} maxLength={280} placeholder="What this app does" onChange={(event) => setDescription(event.target.value)} />
        </Field>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </form>
    </Drawer>
  );
}
