import type { Metadata } from "next";
import { Team } from "@/components/console/team";

export const metadata: Metadata = { title: "Team" };

export default function Page() {
  return <Team />;
}
