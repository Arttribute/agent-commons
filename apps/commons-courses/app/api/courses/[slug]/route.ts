import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { getCourseCollaboratorRole } from "@/lib/educator-auth";
import { getCourseStartStatus } from "@/lib/course-schedule";
import Course from "@/models/Course";
import type { ICourse } from "@/models/Course";
import Enrollment, { type IEnrollment } from "@/models/Enrollment";
import { isInstallmentOverdue } from "@/lib/installment-enforcement";
import { publicCourseData } from "@/lib/public-course-data";

type PublicCourse = {
  _id: unknown;
  startDate?: Date;
  modules?: { lessons?: { isFree?: boolean; feed?: unknown }[] }[];
  catalogVisibility?: "public" | "private";
  educator?: { userId?: unknown };
  [key: string]: unknown;
};

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    await connectDB();
    const course = (await Course.findOne({
      slug,
      published: true,
    }).lean()) as PublicCourse | null;
    if (!course) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    const startStatus = getCourseStartStatus(course.startDate);
    const hasFeed = course.modules?.some((module) =>
      module.lessons?.some((lesson) => lesson.feed),
    );
    if (course.catalogVisibility === "private" || hasFeed) {
      const session = await auth();
      const manages = Boolean(
        session?.user?.id &&
        (session.user.role === "admin" ||
          String(course.educator?.userId || "") === session.user.id ||
          getCourseCollaboratorRole(course as unknown as ICourse, {
            userId: session.user.id,
            email: session.user.email,
          })),
      );
      const enrolled =
        !manages && session?.user?.id
          ? await Enrollment.findOne({
              userId: session.user.id,
              courseId: course._id,
              status: { $ne: "cancelled" },
            })
              .select(
                "accessLevel currentInstallment paymentStatus paidAmount totalAmountDue paymentGraceEndsAt",
              )
              .lean<IEnrollment>()
          : null;
      if (!manages && !enrolled && course.catalogVisibility === "private") {
        return NextResponse.json({ error: "Not found." }, { status: 404 });
      }
      if (!manages && hasFeed) {
        const overdue =
          enrolled &&
          (enrolled.paymentStatus === "overdue" ||
            isInstallmentOverdue(enrolled));
        for (const [index, module] of (course.modules ?? []).entries()) {
          const locked =
            enrolled?.accessLevel === "partial" &&
            index > Math.max(0, (enrolled.currentInstallment ?? 0) - 1);
          for (const lesson of module.lessons ?? []) {
            if (
              !startStatus.started ||
              overdue ||
              locked ||
              (!enrolled && !lesson.isFree)
            ) {
              delete lesson.feed;
            }
          }
        }
      }
    }
    return NextResponse.json(
      {
        ...publicCourseData(course),
        hasStarted: startStatus.started,
        startDateLabel: startStatus.label,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "Server error." }, { status: 500 });
  }
}
