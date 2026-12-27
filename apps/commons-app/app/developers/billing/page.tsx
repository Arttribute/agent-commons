import type { Metadata } from "next";
import { Billing } from "@/components/console/billing";

export const metadata: Metadata = { title: "Billing" };

export default function Page() {
  return <Billing />;
}
