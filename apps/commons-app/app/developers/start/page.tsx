import type { Metadata } from "next";
import { Start } from "@/components/console/start";

export const metadata: Metadata = { title: "Get started" };

export default function Page() {
  return <Start />;
}
