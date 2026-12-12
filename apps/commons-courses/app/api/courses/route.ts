import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import Course from "@/models/Course";
import { publicCourseData } from "@/lib/public-course-data";

export async function GET() {
  try {
    await connectDB();
    const courses = await Course.find({
      published: true,
      catalogVisibility: { $ne: "private" },
    })
      .select(
        "-modules -accessProgram -cohorts -collaborators -registrationRevision -programmeWorkspace",
      )
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json(courses.map((course) => publicCourseData(course)));
  } catch {
    return NextResponse.json({ error: "Server error." }, { status: 500 });
  }
}
