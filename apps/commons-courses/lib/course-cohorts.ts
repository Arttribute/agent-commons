import { z } from "zod";
import { RegistrationError } from "./registration-policy";

const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/);
const secureUrl = z
  .string()
  .url()
  .max(2000)
  .refine((s) => new URL(s).protocol === "https:", "Use an HTTPS link");
export const showcaseSchema = z.object({
  published: z.boolean().default(false),
  title: z.string().trim().min(2).max(120),
  summary: z.string().trim().max(600).default(""),
  items: z
    .array(
      z.object({
        id: identifier,
        title: z.string().trim().min(2).max(120),
        team: z.string().trim().min(2).max(100),
        description: z.string().trim().max(600),
        kind: z.enum(["game", "app", "comic", "film", "other"]),
        url: secureUrl,
        coverImageUrl: z.union([z.literal(""), secureUrl]).default(""),
        controls: z.string().trim().max(300).default(""),
      }),
    )
    .max(100),
});
export const cohortSchema = z
  .object({
    id: identifier,
    title: z.string().trim().min(2).max(120),
    status: z.enum(["draft", "open", "closed", "completed"]),
    startDate: z.string().datetime(),
    endDate: z.string().datetime(),
    timezone: z.string().refine((s) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: s });
        return true;
      } catch {
        return false;
      }
    }, "Choose a valid timezone"),
    when: z.string().trim().min(2).max(200),
    location: z.string().trim().max(200),
    price: z.number().min(0).max(10_000_000).multipleOf(0.01),
    currency: z.enum(["KES", "NGN", "GHS", "ZAR", "USD"]),
    capacity: z.number().int().min(1).max(1_000_000).nullable(),
    summary: z.string().trim().max(600).default(""),
    terms: z.string().trim().max(10_000).default(""),
  })
  .refine((v) => v.endDate >= v.startDate, "End must follow start");
export type CourseCohort = z.infer<typeof cohortSchema> & {
  accessProgram?: Record<string, any>;
  showcase?: z.infer<typeof showcaseSchema> | null;
};

// Enrollment remains the shared curriculum entitlement. Bookings, capacity,
// concessions and payment snapshots belong to an individual cohort.
export function resolveCohort(
  course: any,
  requested?: string | null,
): CourseCohort | null {
  const id = requested || course.activeCohortId;
  if (!course.cohorts?.length) {
    if (requested) throw new RegistrationError("Cohort not found", 404);
    return null;
  }
  const cohort = course.cohorts.find((c: CourseCohort) => c.id === id);
  if (!cohort) throw new RegistrationError("Cohort not found", 404);
  return cohort;
}

export function courseForCohort(course: any, requested?: string | null) {
  const cohort = resolveCohort(course, requested);
  if (!cohort) return course;
  const source =
    typeof course.toObject === "function" ? course.toObject() : course;
  return {
    ...source,
    cohortId: cohort.id,
    cohortTitle: cohort.title,
    price: cohort.price,
    currency: cohort.currency,
    maxEnrollments: cohort.capacity,
    description: cohort.summary || source.description,
    accessProgram: cohort.accessProgram || {},
    registration: {
      ...source.registration,
      status:
        cohort.status === "open" &&
        new Date(cohort.endDate).getTime() > Date.now()
          ? "open"
          : "closed",
      when: cohort.when,
      location: cohort.location,
      terms: cohort.terms,
    },
  };
}

export function paymentCohortId(course: any, payment: any): string | undefined {
  return (
    payment.metadata?.registration?.cohortId ||
    course.legacyCohortId ||
    undefined
  );
}

export function cohortPaymentFilter(course: any, cohortId?: string | null) {
  if (!cohortId) return {};
  resolveCohort(course, cohortId);
  const field = "metadata.registration.cohortId";
  return cohortId === course.legacyCohortId
    ? { $or: [{ [field]: cohortId }, { [field]: { $exists: false } }] }
    : { [field]: cohortId };
}
