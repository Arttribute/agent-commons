import type { Metadata } from "next";
import { Limits } from "@/components/console/limits";

export const metadata: Metadata = { title: "Limits" };

export default function Page() {
  return <Limits />;
}
