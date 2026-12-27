import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ConsoleModel } from "@/components/console/models/pages";
import { getCatalog } from "@/lib/catalog";

type Props = { params: Promise<{ id: string[] }> };
const nameOf = async (params: Props["params"]) => (await params).id.map(decodeURIComponent).join("/");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = await nameOf(params);
  return { title: (await getCatalog())?.models.find((model) => model.id === id)?.name ?? "Model" };
}

export default async function Page({ params }: Props) {
  const id = await nameOf(params);
  const catalog = await getCatalog();
  if (catalog && !catalog.models.some((model) => model.id === id)) notFound();
  return <ConsoleModel catalog={catalog} id={id} />;
}
