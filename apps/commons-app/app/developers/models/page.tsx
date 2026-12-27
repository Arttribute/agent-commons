import type { Metadata } from "next";
import { ConsoleModels } from "@/components/console/models/pages";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Models" };

export default async function Page() {
  return <ConsoleModels catalog={await getCatalog()} />;
}
