import Course from "@/models/Course";
import { connectDB } from "@/lib/db";
import {
  resolveCohort,
  showcaseSchema,
  type CourseCohort,
} from "@/lib/course-cohorts";
import {
  parse,
  slugSchema,
  RegistrationError,
} from "@/lib/registration-policy";

export async function publicShowcase(slug: string, cohortId?: string | null) {
  parse(slugSchema, slug);
  await connectDB();
  const course = await Course.findOne({ slug, published: true });
  if (!course) throw new RegistrationError("Showcase not found", 404);
  const cohorts: CourseCohort[] = (course.cohorts || []).filter(
    (c: CourseCohort) => c.showcase?.published,
  );
  const cohort = resolveCohort(course, cohortId || cohorts.at(-1)?.id);
  if (!cohort?.showcase?.published)
    throw new RegistrationError("Showcase not found", 404);
  return {
    slug: course.slug,
    courseTitle: course.title,
    pageSlug: course.registration?.pageSlug,
    cohortId: cohort.id,
    cohortTitle: cohort.title,
    when: cohort.when,
    cohorts: cohorts.map((c: CourseCohort) => ({ id: c.id, title: c.title })),
    ...showcaseSchema.parse(cohort.showcase),
  };
}
