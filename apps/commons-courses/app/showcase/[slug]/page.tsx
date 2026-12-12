import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicShowcase } from "@/lib/course-showcase";
import { RegistrationError } from "@/lib/registration-policy";

export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ cohort?: string }>;
};
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: "Project showcase", robots: { index: false, follow: false } };
}
export default async function Page({ params, searchParams }: Props) {
  let showcase;
  try {
    showcase = await publicShowcase(
      (await params).slug,
      (await searchParams).cohort,
    );
  } catch (error) {
    if (error instanceof RegistrationError && error.status === 404) notFound();
    throw error;
  }
  return (
    <main className="min-h-screen bg-[#faf8f2] px-6 py-12 text-[#21314b]">
      <div className="mx-auto max-w-6xl">
        {showcase.pageSlug && (
          <Link href={`/p/${showcase.pageSlug}`} className="text-sm underline">
            {showcase.courseTitle}
          </Link>
        )}
        <p className="mt-12 text-sm font-medium uppercase tracking-widest text-[#325ad2]">
          {showcase.cohortTitle}
        </p>
        <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
          {showcase.title}
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-stone-600">
          {showcase.summary}
        </p>
        {showcase.cohorts.length > 1 && (
          <nav
            aria-label="Showcase cohorts"
            className="mt-6 flex gap-4 text-sm"
          >
            {showcase.cohorts.map((c) => (
              <Link
                key={c.id}
                href={`/showcase/${showcase.slug}?cohort=${c.id}`}
                aria-current={c.id === showcase.cohortId ? "page" : undefined}
                className="underline"
              >
                {c.title}
              </Link>
            ))}
          </nav>
        )}
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {showcase.items.map((item) => (
            <article
              key={item.id}
              className="overflow-hidden rounded-2xl border border-[#21314b]/10 bg-white"
            >
              {item.coverImageUrl && (
                <img
                  alt={`${item.title} game preview`}
                  src={item.coverImageUrl}
                  className="aspect-video w-full bg-stone-100 object-cover"
                />
              )}
              <div className="p-6">
                <p className="text-sm font-medium text-[#325ad2]">
                  {item.team}
                </p>
                <h2 className="mt-2 text-2xl font-semibold">{item.title}</h2>
                <p className="mt-3 text-stone-600">{item.description}</p>
                {item.controls && (
                  <p className="mt-3 text-sm text-stone-500">{item.controls}</p>
                )}
                <a
                  className="mt-5 inline-flex rounded-full bg-[#21314b] px-5 py-3 text-sm font-medium text-white"
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.kind === "game" ? "Play the game" : "View project"} ↗
                </a>
              </div>
            </article>
          ))}
        </div>
        <p className="mt-10 text-sm text-stone-500">
          Made by the camp teams with AI as a creative tool.
        </p>
      </div>
    </main>
  );
}
