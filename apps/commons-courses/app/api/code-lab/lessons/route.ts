import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import {
  buildManagedCoursesFilter,
  getCourseCollaboratorRole,
} from "@/lib/educator-auth";
import { lessonOwnerNames } from "@/lib/code-lab/educator";
import type { StudioDirectory } from "@/lib/code-lab/directory";
import Course, { type ICourse } from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import LabWorkspace, { type ILabWorkspace } from "@/models/LabWorkspace";
import User, { type IUser } from "@/models/User";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id)
    return Response.json(
      { error: "Sign in to see your lessons." },
      { status: 401 },
    );
  await connectDB();
  const userId = session.user.id;
  const [user, enrolled] = await Promise.all([
    User.findById(userId)
      .select("role email")
      .lean<Pick<IUser, "role" | "email">>(),
    Enrollment.distinct("courseId", { userId, status: { $ne: "cancelled" } }),
  ]);
  if (!user)
    return Response.json({ error: "Account not found." }, { status: 401 });
  const actor = { userId, email: user.email, role: user.role };
  const courses = await Course.find(
    user.role === "admin"
      ? {}
      : {
          $or: [
            buildManagedCoursesFilter(actor),
            { _id: { $in: enrolled }, published: true },
          ],
        },
  )
    .select("title slug published educator.userId educator.name collaborators")
    .sort({ title: 1 })
    .lean<ICourse[]>();
  const managed = courses.filter(
    (course) =>
      user.role === "admin" ||
      String(course.educator?.userId) === userId ||
      !!getCourseCollaboratorRole(course, actor),
  );
  const managedIds = new Set(managed.map((c) => String(c._id)));
  const byId = new Map(courses.map((c) => [String(c._id), c]));

  // Live participants enter through their session so that joining, invite
  // and copilot rules still apply. Never include project or submission data.
  const labs = await LabWorkspace.find({
    studio: { $exists: true },
    $or: [
      { courseId: { $in: [...managedIds] } },
      {
        courseId: {
          $in: courses
            .filter(
              (c) =>
                c.published &&
                enrolled.some((id) => String(id) === String(c._id)),
            )
            .map((c) => c._id),
        },
        visibility: "course",
      },
    ],
  })
    .select("courseId ownerUserId title visibility")
    .sort({ updatedAt: -1 })
    .lean<ILabWorkspace[]>();
  const destinations = managed.filter((c) => c.educator?.userId);
  const names = await lessonOwnerNames([
    ...destinations.map((course) => ({
      course,
      ownerId: String(course.educator!.userId),
    })),
    ...labs.map((lab) => ({
      course: byId.get(String(lab.courseId))!,
      ownerId: String(lab.ownerUserId),
    })),
  ]);
  const directory: StudioDirectory = {
    courses: destinations.map((c) => ({
      slug: c.slug,
      title: c.title,
      published: !!c.published,
      ownerName: names.get(String(c.educator!.userId)) || "Course educator",
    })),
    lessons: labs.map((lab) => ({
      id: String(lab._id),
      title: lab.title,
      ownerName: names.get(String(lab.ownerUserId)) || "Course educator",
      ownedByMe: String(lab.ownerUserId) === userId,
      courseTitle: byId.get(String(lab.courseId))!.title,
      manages: managedIds.has(String(lab.courseId)),
      live: lab.visibility === "live",
    })),
  };
  return Response.json(directory, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
