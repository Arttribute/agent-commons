import { redirect } from "next/navigation";
import { Home } from "@/components/console/home";

/** Addresses from before each view had a page of its own. */
const moved: Record<string, string> = {
  agents: "/developers/play/agents", services: "/developers/start", keys: "/developers/keys",
  usage: "/developers/usage", billing: "/developers/billing", quickstart: "/developers/start",
};

export default async function DevelopersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const tab = typeof query.tab === "string" ? query.tab : "";
  if (tab) {
    const view = query.view;
    const path = tab === "usage" && view === "requests" ? "/developers/logs"
      : tab === "usage" && view === "limits" ? "/developers/limits" : moved[tab] ?? "/developers";
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (name !== "tab" && typeof value === "string" && !(name === "view" && (value === "requests" || value === "limits"))) params.set(name, value);
    const text = params.toString();
    redirect(text ? `${path}?${text}` : path);
  }
  return <Home />;
}
