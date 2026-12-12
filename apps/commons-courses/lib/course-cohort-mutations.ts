import mongoose, { type ClientSession } from "mongoose";
import Course from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";
import {
  cohortSchema,
  showcaseSchema,
  type CourseCohort,
} from "@/lib/course-cohorts";
import { normalizeAccessProgramInput } from "@/lib/course-input";

/** Shared by the educator editor and copilot. Caller owns authorization and transaction. */
export async function applyCourseCohortMutation(
  course: any,
  body: any,
  session: ClientSession,
) {
  if (body.action === "activate") {
    if (!course.cohorts?.some((c: CourseCohort) => c.id === body.id))
      throw new Error("Cohort not found");
    course.activeCohortId = body.id;
  } else {
    const parsed = cohortSchema.parse(body.cohort);
    if (parsed.currency !== (course.currency || "USD").toUpperCase())
      throw new Error(
        "Use the course currency for every cohort so sales totals stay consistent",
      );
    const existing = course.cohorts?.find(
      (c: CourseCohort) => c.id === parsed.id,
    );
    if (body.action !== "create" && !existing)
      throw new Error("Cohort not found");
    if (body.action === "create" && existing)
      throw new Error("Choose a unique cohort ID");
    const cohorts: CourseCohort[] = [...(course.cohorts || [])];
    // Preserve legacy bookings before enabling the first dated cohort.
    const needsLegacy =
      !cohorts.length &&
      (course.registration?.enabled ||
        (await Enrollment.exists({ courseId: course._id }).session(session)) ||
        (await Payment.exists({ courseId: course._id }).session(session)));
    if (needsLegacy) {
      if (parsed.id === "previous-dates")
        throw new Error("That cohort ID is reserved");
      const dates = (course.sessionDates || [])
        .map((d: Date) => new Date(d).toISOString())
        .sort();
      const start = course.startDate
        ? new Date(course.startDate).toISOString()
        : new Date().toISOString();
      cohorts.push({
        id: "previous-dates",
        title: course.registration?.when || "Previous dates",
        status: "closed",
        startDate: start,
        endDate: dates.at(-1) || start,
        timezone: "Africa/Nairobi",
        when: course.registration?.when || "Previous dates",
        location: course.registration?.location || "",
        price: course.price,
        currency: course.currency as CourseCohort["currency"],
        capacity: course.maxEnrollments ?? null,
        summary: course.description,
        terms: course.registration?.terms || "",
        accessProgram: JSON.parse(JSON.stringify(course.accessProgram || {})),
      });
      course.legacyCohortId = "previous-dates";
      await Enrollment.updateMany(
        { courseId: course._id },
        { $addToSet: { cohortIds: "previous-dates" } },
        { session },
      );
    }
    const next = {
      ...parsed,
      showcase:
        body.showcase !== undefined
          ? showcaseSchema.parse(body.showcase)
          : existing?.showcase,
      accessProgram: body.accessProgram
        ? normalizeAccessProgramInput(body.accessProgram)
        : existing?.accessProgram || {},
    };
    // Counters are server-owned even when an educator edits the code rules.
    if (body.accessProgram)
      for (const group of [
        "discounts",
        "earlyPaymentDiscounts",
        "scholarships",
        "passes",
        "affiliates",
      ]) {
        const old = (existing?.accessProgram as any)?.[group] || [];
        for (const rule of (next.accessProgram as any)[group] || []) {
          const prior = old.find(
            (r: any) => r.id === rule.id || (r.code && r.code === rule.code),
          );
          if (prior) rule.id = prior.id;
          rule.redeemedCount = prior?.redeemedCount || 0;
          rule.conversions = prior?.conversions || 0;
        }
      }
    course.cohorts = [...cohorts.filter((c) => c.id !== parsed.id), next];
    if (!course.activeCohortId) course.activeCohortId = parsed.id;
  }
  const featured = course.cohorts?.find(
    (c: CourseCohort) => c.id === course.activeCohortId,
  );
  if (featured) {
    course.price = featured.price;
    course.currency = featured.currency;
    course.isFree = featured.price === 0;
    course.maxEnrollments = featured.capacity ?? undefined;
    course.startDate = new Date(featured.startDate);
    course.nextSessionDate = new Date(featured.startDate);
    if (featured.summary) course.description = featured.summary;
    course.registration = {
      agreementText:
        "I agree to register for this programme and its booking terms.",
      ...course.registration,
      enabled: true,
      when: featured.when,
      location: featured.location,
      terms: featured.terms,
      status: featured.status === "open" ? "open" : "closed",
    };
  }
  course.markModified("cohorts");
}
