import User from "@/models/User";
import type { ICourse } from "@/models/Course";

type CourseOwner = Pick<ICourse, "educator">;
export const missingEducator =
  "Assign an educator to this course before creating a lesson.";

// Only use the course loaded by the permission check. Collaborators, admins
// and approved copilot actions can author a lesson on the educator's behalf.
export async function studioOwnership(
  course: CourseOwner,
  createdByUserId: string,
) {
  const ownerUserId = course.educator?.userId;
  if (
    !ownerUserId ||
    !(await User.exists({
      _id: ownerUserId,
      role: { $in: ["educator", "admin"] },
    }))
  )
    return null;
  return { ownerUserId, createdByUserId };
}

function displayName(value?: string) {
  const name = value?.trim();
  return name && !name.includes("@") ? name : undefined;
}

// Resolve old records against the stored owner. Never credit a different
// educator if a course changes hands. Batch the fallback for the directory.
export async function lessonOwnerNames(
  items: { course: CourseOwner; ownerId: string }[],
) {
  const names = new Map<string, string>();
  const unresolved = new Set<string>();
  for (const { course, ownerId } of items) {
    const name = displayName(course.educator?.name);
    if (name && String(course.educator?.userId) === ownerId)
      names.set(ownerId, name);
    else if (ownerId) unresolved.add(ownerId);
  }
  if (unresolved.size) {
    const users = await User.find({ _id: { $in: [...unresolved] } })
      .select("name")
      .lean<{ _id: unknown; name: string }[]>();
    for (const user of users) {
      const name = displayName(user.name);
      if (name && !names.has(String(user._id)))
        names.set(String(user._id), name);
    }
  }
  return names;
}
