import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Playground } from "@/components/console/play/playground";
import { playgrounds } from "@/components/console/play/kinds";
import { getCatalog } from "@/lib/catalog";

type Props = { params: Promise<{ kind: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  return { title: `${playgrounds.find((item) => item.id === kind)?.label ?? "Playground"} playground` };
}

export default async function Page({ params }: Props) {
  const { kind } = await params;
  const item = playgrounds.find((entry) => entry.id === kind);
  if (!item) notFound();
  return <Playground kind={item.id} catalog={item.id === "presence" ? null : await getCatalog()} />;
}
