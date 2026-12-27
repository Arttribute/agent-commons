import type { Metadata } from "next";
import { Projects } from "@/components/console/projects";

export const metadata: Metadata = { title: "Projects" };

export default function Page() {
  return <Projects />;
}
