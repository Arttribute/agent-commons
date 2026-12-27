import type { Metadata } from "next";
import { AppCredits } from "@/components/console/credits";

export const metadata: Metadata = { title: "App credits" };

export default function Page() {
  return <AppCredits />;
}
