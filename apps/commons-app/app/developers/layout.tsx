import type { Metadata } from "next";
import { Suspense } from "react";
import { ConsoleShell } from "@/components/console/shell";

export const metadata: Metadata = {
  title: { default: "Developers · Agent Commons", template: "%s · Agent Commons" },
  description: "Models, playgrounds, keys, logs and teams for apps built on Agent Commons.",
};

export default function DevelopersLayout({ children }: { children: React.ReactNode }) {
  return <Suspense><ConsoleShell>{children}</ConsoleShell></Suspense>;
}
