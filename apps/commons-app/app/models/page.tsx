import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PublicModels } from "@/components/console/models/public";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Models and prices", description: "Every model you can call with one Agent Commons key: chat, images, video, voice, music and live calls, with prices." };

export default async function Page() {
  const catalog = await getCatalog();
  if (!catalog) notFound();
  return <Suspense><PublicModels catalog={catalog} /></Suspense>;
}
