"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, FolderClosed } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DialogTitle } from "@/components/ui/dialog";
import type { CatalogModel } from "@/lib/catalog";
import { docsUrl, type DocsTopic } from "@/lib/docs";
import { MakerIcon } from "./models/maker";
import { navigation } from "./nav";
import { playgrounds } from "./play/kinds";
import { useConsole } from "./context";

const guides: { label: string; to: DocsTopic }[] = [
  { label: "Quickstart", to: "quickstart" },
  { label: "API reference", to: "api" },
  { label: "TypeScript SDK", to: "sdk" },
  { label: "Command line", to: "cli" },
  { label: "Coding agents", to: "assistants" },
  { label: "What limits mean", to: "limits" },
  { label: "What errors mean", to: "errors" },
  { label: "Move a project", to: "move" },
  { label: "Hand over a project", to: "handover" },
];

/** One box that goes anywhere: pages, playgrounds, models, projects and docs. */
export function Palette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const { href, projects, workspaces, choose, can } = useConsole();
  const [models, setModels] = useState<CatalogModel[]>([]);
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      onOpenChange(!open);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [onOpenChange, open]);
  useEffect(() => {
    if (!open || models.length) return;
    fetch("/api/developers/catalog").then((answer) => answer.json()).then((body) => setModels(body.data?.models ?? [])).catch(() => undefined);
  }, [models.length, open]);
  const go = (path: string) => { onOpenChange(false); router.push(href(path)); };
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <DialogTitle className="sr-only">Search the console</DialogTitle>
      <CommandInput placeholder="Go to a page, model or project" />
      <CommandList className="max-h-[min(26rem,60dvh)] overscroll-contain [&_[cmdk-item]_svg]:!h-4 [&_[cmdk-item]_svg]:!w-4">
        <CommandEmpty>Nothing matches that.</CommandEmpty>
        <CommandGroup heading="Pages">
          {navigation.flatMap((group) => group.items).filter((item) => !item.needs || can(item.needs)).map(({ href: path, label, icon: Icon, words }) => (
            <CommandItem key={path} value={`${label} ${words ?? ""}`} onSelect={() => go(path)}><Icon className="mr-2.5" strokeWidth={1.75} />{label}</CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Playground">
          {playgrounds.map(({ id, label, icon: Icon, words }) => (
            <CommandItem key={id} value={`playground ${label} ${words}`} onSelect={() => go(`/developers/play/${id}`)}><Icon className="mr-2.5" strokeWidth={1.75} />{label}</CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Models">
          {models.map((model) => (
            <CommandItem key={model.id} value={`${model.name} ${model.id} ${model.makerName} ${model.kind}`} onSelect={() => go(`/developers/models/${model.id}`)}>
              <MakerIcon maker={model.maker} className="mr-2.5" size={16} />{model.name}<span className="ml-auto text-xs text-muted-foreground">{model.makerName}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        {projects.length > 1 && (
          <CommandGroup heading="Projects">
            {projects.filter((item) => item.status === "active").map((item) => (
              <CommandItem key={item.id} value={`project ${item.name} ${item.id}`} onSelect={() => { onOpenChange(false); choose({ project: item.id }, "/developers"); }}>
                <FolderClosed className="mr-2.5" strokeWidth={1.75} />{item.name}
                <span className="ml-auto text-xs text-muted-foreground">{workspaces.find((space) => space.id === item.workspaceId)?.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Docs">
          {guides.map((item) => (
            <CommandItem key={item.to} value={`docs ${item.label}`} onSelect={() => { onOpenChange(false); window.open(docsUrl(item.to), "_blank", "noopener"); }}><BookOpen className="mr-2.5" strokeWidth={1.75} />{item.label}</CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
