import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ModelsUnavailable, PublicModels } from "@/components/console/models/public";
import { getCatalog } from "@/lib/catalog";

type Props = { params: Promise<{ id: string[] }> };
const nameOf = async (params: Props["params"]) => (await params).id.map(decodeURIComponent).join("/");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = await nameOf(params);
  const model = (await getCatalog())?.models.find((item) => item.id === id);
  return { title: model ? `${model.name} by ${model.makerName}` : "Model", description: model?.description };
}

export default async function Page({ params }: Props) {
  const id = await nameOf(params);
  const catalog = await getCatalog();
  if (!catalog) return <ModelsUnavailable />;
  if (!catalog.models.some((model) => model.id === id)) notFound();
  return <Suspense><PublicModels catalog={catalog} id={id} /></Suspense>;
}
