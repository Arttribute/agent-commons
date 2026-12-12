import { NextRequest, NextResponse } from "next/server";
import { requireEducatorCourse } from "@/lib/educator-auth";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";
import { cohortPaymentFilter } from "@/lib/course-cohorts";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const result = await requireEducatorCourse(slug);
  if (result.error) return result.error;

  const query = req.nextUrl.searchParams.get("cohort");
  const selected =
    query === "all" ? undefined : query || result.course.activeCohortId;
  if (selected && !result.course.cohorts?.some((c) => c.id === selected))
    return NextResponse.json({ error: "Cohort not found" }, { status: 404 });
  const registrations = await Payment.find({
    courseId: result.course._id,
    status: "completed",
    "metadata.registration.status": "confirmed",
    ...cohortPaymentFilter(result.course, selected),
  })
    .select("metadata.registration providerReference amount currency")
    .lean();
  const enrollments = await Enrollment.find({
    courseId: result.course._id,
    ...(selected ? { cohortIds: selected } : {}),
  })
    .populate("userId", "name email")
    .sort({ enrolledAt: -1 })
    .lean();

  return NextResponse.json({ enrollments, registrations, cohortId: selected });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const result = await requireEducatorCourse(slug);
  if (result.error) return result.error;

  const { enrollmentId, status, accessLevel, paymentStatus } = await req.json();
  if (!enrollmentId) {
    return NextResponse.json(
      { error: "enrollmentId is required." },
      { status: 400 },
    );
  }

  const update: Record<string, string> = {};
  if (["active", "completed", "cancelled"].includes(status))
    update.status = status;
  if (["full", "partial"].includes(accessLevel))
    update.accessLevel = accessLevel;
  if (["free", "paid", "partial", "overdue"].includes(paymentStatus)) {
    update.paymentStatus = paymentStatus;
  }

  const enrollment = await Enrollment.findOneAndUpdate(
    { _id: enrollmentId, courseId: result.course._id },
    { $set: update },
    { new: true },
  );

  if (!enrollment) {
    return NextResponse.json(
      { error: "Enrollment not found." },
      { status: 404 },
    );
  }

  return NextResponse.json({ enrollment });
}
