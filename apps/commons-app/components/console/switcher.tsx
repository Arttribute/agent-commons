"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Check, ChevronsUpDown, Plus, User, Users } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useConsole } from "./context";
import { NewWorkspace } from "./workspace-forms";

const short = { production: "Live", staging: "Staging", development: "Dev" } as const;

/** Which workspace and project everything on screen belongs to. */
export function Switcher({ onPicked }: { onPicked?: () => void }) {
  const { workspaces, projects, workspace, project, choose, loading } = useConsole();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState(false);
  if (loading && !workspace) return <div aria-hidden className="h-[52px] animate-pulse rounded-lg bg-muted" />;
  if (!workspace) return null;
  const pick = (next: { project?: string; workspace?: string }, path?: string) => { setOpen(false); choose(next, path); onPicked?.(); };
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={`Project: ${project?.name ?? "none"}, workspace: ${workspace.name}. Change`}
            className="flex w-full items-center gap-2.5 rounded-lg border border-border bg-white px-2.5 py-2 text-left shadow-card transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Mark name={workspace.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium leading-5">{project?.name ?? "No project"}</span>
              <span className="block truncate text-xs leading-4 text-muted-foreground">{workspace.name}</span>
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[17.5rem] rounded-xl p-0 shadow-floating">
          <Command className="rounded-xl" filter={(value, search) => (value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
            {projects.length > 5 && <CommandInput placeholder="Find a project" />}
            <CommandList className="max-h-[min(24rem,60dvh)] overscroll-contain">
              <CommandEmpty>No project matches that.</CommandEmpty>
              {workspaces.map((space) => {
                const inside = projects.filter((item) => item.workspaceId === space.id && item.status === "active");
                const Icon = space.kind === "personal" ? User : Users;
                return (
                  <CommandGroup key={space.id} heading={
                    <span className="flex items-center gap-1.5 font-normal"><Icon className="h-3.5 w-3.5" strokeWidth={1.75} /><span className="truncate">{space.name}</span></span>}>
                    {inside.map((item) => (
                      <CommandItem key={item.id} value={`${item.name} ${space.name} ${item.id}`} onSelect={() => pick({ project: item.id })} className="gap-2 rounded-md">
                        <Check className={cn("h-4 w-4 shrink-0", item.id === project?.id ? "opacity-100" : "opacity-0")} strokeWidth={1.75} />
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        <span className="text-xs text-muted-foreground">{short[item.environment] ?? ""}</span>
                      </CommandItem>
                    ))}
                    {!inside.length && (
                      <CommandItem value={`${space.name} ${space.id}`} onSelect={() => pick({ workspace: space.id }, pathname === "/developers/logs" ? undefined : "/developers/projects")} className="gap-2 rounded-md text-muted-foreground">
                        <Check className={cn("h-4 w-4 shrink-0", !project && space.id === workspace.id ? "opacity-100" : "opacity-0")} strokeWidth={1.75} />No projects yet
                      </CommandItem>
                    )}
                  </CommandGroup>
                );
              })}
              <CommandSeparator />
              <CommandGroup>
                {workspace.permissions.includes("projects.create") && (
                  <CommandItem value="new project create" onSelect={() => pick(project ? { project: project.id } : { workspace: workspace.id }, "/developers/projects?new=1")} className="gap-2 rounded-md">
                    <Plus className="h-4 w-4" strokeWidth={1.75} />New project
                  </CommandItem>
                )}
                <CommandItem value="new team workspace create" onSelect={() => { setOpen(false); setMaking(true); }} className="gap-2 rounded-md">
                  <Users className="h-4 w-4" strokeWidth={1.75} />New team workspace
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <NewWorkspace open={making} onOpenChange={setMaking} />
    </>
  );
}

/** A workspace's initial, in the same neutral tile everywhere. */
export function Mark({ name, className }: { name: string; className?: string }) {
  return <span aria-hidden className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-100 text-xs font-medium text-teal-900 dark:bg-teal-900/50 dark:text-teal-100", className)}>{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}
