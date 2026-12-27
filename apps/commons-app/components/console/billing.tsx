"use client";

import { Balance, Prices } from "@/components/developers/billing";
import { useConsole, useParam } from "./context";
import { Gate, Page, Tabs } from "./ui";

const views = [{ id: "balance", label: "Balance" }, { id: "prices", label: "Prices" }] as const;

export function Billing() {
  const { workspace, projects, can } = useConsole();
  const [view, setView] = useParam("view", "balance");
  const [topup] = useParam("topup");
  const shown = view === "prices" ? "prices" : "balance";
  return (
    <Page title="Billing" docs="billing" hint={`Prepaid and pay as you go. One balance pays for every project in ${workspace?.name ?? "this workspace"}.`}
      tabs={<Tabs label="Billing" value={shown} items={[...views]} onChange={setView} />}>
      <Gate need="workspace">
        {shown === "prices" ? <Prices /> : workspace && (can("billing.read")
          ? <Balance key={workspace.id} workspaceId={workspace.id} topup={topup || null} team={workspace.kind !== "personal"} readOnly={!can("billing.manage")} projects={projects.filter((project) => project.workspaceId === workspace.id)} />
          : <p className="text-sm text-muted-foreground">Only owners, admins and billing managers can see the balance.</p>)}
      </Gate>
    </Page>
  );
}
