import Link from "next/link";
import { requireEducatorCourse } from "@/lib/educator-auth";
import { CourseEditor } from "@/components/educator/course-editor";
import { CourseSectionHeader } from "@/components/educator/course-section-header";

export default async function CourseSalesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await requireEducatorCourse(slug);
  if (!result.error && result.course.cohorts?.length)
    return (
      <>
        <CourseSectionHeader section="sales" />
        <p className="text-sm text-muted-foreground">
          Prices, places and discount codes are set separately for each cohort.
        </p>
        <Link
          className="mt-4 inline-block underline"
          href={`/educator/courses/${slug}/cohorts`}
        >
          Manage cohort pricing and offers
        </Link>
      </>
    );
  return (
    <>
      <CourseSectionHeader section="sales" />
      <CourseEditor slug={slug} section="access" />
    </>
  );
}
