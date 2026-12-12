import { redirect } from "next/navigation";
import { requireEducatorCourse } from "@/lib/educator-auth";
import { CourseSectionHeader } from "@/components/educator/course-section-header";
import { CohortManager } from "@/components/educator/cohort-manager";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await requireEducatorCourse(slug);
  if (result.error) redirect("/educator");
  return (
    <>
      <CourseSectionHeader section="learners" />
      <CohortManager
        slug={slug}
        cohorts={JSON.parse(JSON.stringify(result.course.cohorts || []))}
        activeId={result.course.activeCohortId}
        currency={result.course.currency || "USD"}
      />
    </>
  );
}
