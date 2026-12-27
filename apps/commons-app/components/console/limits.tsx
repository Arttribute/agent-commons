"use client";

import { LimitsView } from "@/components/developers/limits-view";
import { useConsole } from "./context";
import { Gate, Page } from "./ui";

export function Limits() {
  const { project, can } = useConsole();
  return (
    <Page title="Limits" docs="limits" width="max-w-3xl" hint="How much this project may use, and how close it is right now.">
      <Gate>{project && <LimitsView key={project.id} projectId={project.id} readOnly={!can("limits.manage")} />}</Gate>
    </Page>
  );
}
