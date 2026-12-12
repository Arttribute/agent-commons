import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import Course from "@/models/Course";
import { requireEducatorCourse } from "@/lib/educator-auth";
import { applyCourseCohortMutation } from "@/lib/course-cohort-mutations";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const result = await requireEducatorCourse((await params).slug);
  if (result.error) return result.error;
  try {
    const body = await req.json();
    await mongoose.connection.transaction(async (session) => {
      const course = await Course.findById(result.course._id).session(session);
      if (!course) throw new Error("Course not found");
      await Course.updateOne(
        { _id: course._id },
        { $inc: { registrationRevision: 1 } },
        { session },
      );
      await applyCourseCohortMutation(course, body, session);
      await course.save({ session });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Could not save cohort",
      },
      { status: 400 },
    );
  }
}
