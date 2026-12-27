import type { Metadata } from "next";
import { Suspense } from "react";
import { ModelsUnavailable, PublicModels } from "@/components/console/models/public";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Models and prices", description: "Every model you can call with one Agent Commons key: chat, images, video, voice, music and live calls, with prices." };

export default async function Page() {
  const catalog = await getCatalog();
  if (!catalog) return <ModelsUnavailable />;
  return <Suspense><PublicModels catalog={catalog} /></Suspense>;
}
