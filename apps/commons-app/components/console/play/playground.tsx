"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { Problem } from "@/components/developers/kit";
import type { Catalog } from "@/lib/catalog";
import { useConsole, type Project } from "../context";
import { Empty, Gate, Page, Tabs, Waiting } from "../ui";
import { playgrounds, type PlayId } from "./kinds";

export type PlayProps = { project: Project; catalog: Catalog };

const Wait = () => <div className="p-6"><Waiting rows={3} /></div>;
const load = (get: () => Promise<ComponentType<PlayProps>>) => dynamic(get, { loading: Wait });
const PresencePlay = dynamic(() => import("./presence").then((file) => file.PresencePlay), { loading: Wait });
const views: Record<Exclude<PlayId, "presence">, ComponentType<PlayProps>> = {
  chat: load(() => import("./chat").then((file) => file.ChatPlay)),
  images: load(() => import("./media").then((file) => file.ImagePlay)),
  video: load(() => import("./media").then((file) => file.VideoPlay)),
  speech: load(() => import("./voice").then((file) => file.VoicePlay)),
  live: load(() => import("./live").then((file) => file.LivePlay)),
  checks: load(() => import("./checks").then((file) => file.ChecksPlay)),
  agents: load(() => import("./agents").then((file) => file.AgentsPlay)),
  computers: load(() => import("./computers").then((file) => file.ComputersPlay)),
  storage: load(() => import("./storage").then((file) => file.StoragePlay)),
};

export function Playground({ kind, catalog }: { kind: PlayId; catalog: Catalog | null }) {
  const { project, can } = useConsole();
  if (kind === "presence") return <PresencePlay key={project?.id} projectId={project?.id} />;
  const View = views[kind];
  if (project && catalog && can("playground.run")) return <View key={project.id} project={project} catalog={catalog} />;
  return (
    <Page title="Playground" docs={playgrounds.find((item) => item.id === kind)?.docs} tabs={<Tabs<PlayId> label="Playgrounds" value={kind} items={playgrounds.map(({ id, label, icon }) => ({ id, label, icon, href: `/developers/play/${id}` }))} />}>
      <Gate>{!catalog ? <Problem retry={() => window.location.reload()}>The model catalog is not available right now.</Problem>
        : <Empty title="Your role cannot use the playground" docs="roles">Running things costs money, so owners, admins and members can. Ask an admin of this workspace to change your role.</Empty>}</Gate>
    </Page>
  );
}
