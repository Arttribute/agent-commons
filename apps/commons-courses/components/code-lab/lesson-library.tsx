"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { GraduationCap, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StudioDirectory } from "@/lib/code-lab/directory";
import type { Lesson } from "@/lib/code-lab/lessons";
import { levelText } from "@/lib/code-lab/assistance";
import { firstCodeView, levels, type Project } from "@/lib/code-lab/project";

export function useLessonLibrary() {
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{
    userId: string;
    directory?: StudioDirectory;
    attempt: number;
  }>();
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    async function load(id: string) {
      const response = await fetch("/api/code-lab/lessons", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw Error();
      const directory: StudioDirectory = await response.json();
      if (!controller.signal.aborted)
        setResult({ userId: id, directory, attempt });
    }
    void load(userId).catch(() => {
      if (!controller.signal.aborted) setResult({ userId, attempt });
    });
    return () => controller.abort();
  }, [userId, attempt]);
  const current =
    result?.userId === userId && result?.attempt === attempt
      ? result
      : undefined;
  return {
    directory: current?.directory,
    loading: status === "loading" || (!!userId && !current),
    guest: status === "unauthenticated",
    educator:
      session?.user.role === "educator" || session?.user.role === "admin",
    refresh: () => retry((n) => n + 1),
  };
}

export function CourseLessons({
  library,
  currentId,
  close,
  returnTo,
}: {
  library: ReturnType<typeof useLessonLibrary>;
  currentId?: string;
  close: () => void;
  returnTo: string;
}) {
  const { directory, loading, guest, educator, refresh } = library;
  return (
    <section className="mt-5 border-b border-stone-200 pb-5">
      <div className="flex items-center gap-2">
        <GraduationCap size={17} className="text-teal-700" />
        <h3 className="font-semibold">Course lessons</h3>
      </div>
      {guest ? (
        <p className="mt-1 text-sm text-stone-600">
          <Link
            className="text-teal-800 underline"
            href={"/auth/signin?callbackUrl=" + encodeURIComponent(returnTo)}
          >
            Sign in
          </Link>{" "}
          to open lessons from your educators.
        </p>
      ) : loading ? (
        <p role="status" className="mt-1 text-sm text-stone-500">
          Loading lessons…
        </p>
      ) : !directory ? (
        <p role="alert" className="mt-1 text-sm">
          Couldn’t load your courses.{" "}
          <button className="underline" onClick={refresh}>
            Try again
          </button>
        </p>
      ) : (
        <>
          {directory.lessons.length > 0 ? (
            <div className="mt-3 grid max-h-64 gap-2 overflow-auto sm:grid-cols-2">
              {directory.lessons.map((item) => (
                <Link
                  key={item.id}
                  prefetch={false}
                  onClick={close}
                  aria-current={item.id === currentId ? "page" : undefined}
                  href={"/labs/" + item.id}
                  className="min-w-0 rounded-xl border border-stone-200 p-3 hover:border-teal-600 aria-[current=page]:border-teal-600 aria-[current=page]:bg-teal-50"
                >
                  <span className="block truncate text-xs text-teal-800">
                    {item.courseTitle}
                    {item.live && " · Live only"}
                  </span>
                  <strong className="mt-1 block break-words">
                    {item.title}
                  </strong>
                  <span className="block text-xs text-stone-600">
                    Owner · {item.ownerName}
                    {item.ownedByMe
                      ? " (you)"
                      : item.manages
                        ? " · Collaborating"
                        : ""}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-stone-600">
              No course labs yet.{" "}
              {directory.courses.length ? (
                "Open a practice template and choose Create lesson in Guide."
              ) : (
                <Link
                  href={educator ? "/educator/courses/new" : "/courses"}
                  className="underline"
                >
                  {educator ? "Create a course" : "Explore courses"}
                </Link>
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}

const field =
  "mt-1 block w-full rounded-lg border border-stone-300 bg-white p-2 text-sm font-normal";
export function CreateLesson({
  courses,
  lesson,
  project,
}: {
  courses: StudioDirectory["courses"];
  lesson: Lesson;
  project: Project;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [slug, setSlug] = useState(courses[0]?.slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const course = courses.find((item) => item.slug === slug) ?? courses[0];
  if (!course) return null;
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData(event.currentTarget);
      form.set("starterId", lesson.id);
      form.set("project", JSON.stringify(project));
      const res = await fetch(
        "/api/educator/courses/" +
          encodeURIComponent(course.slug) +
          "/lab-workspaces",
        { method: "POST", body: form },
      );
      const data = await res.json();
      if (!res.ok || !data.workspace?.id)
        throw Error(data.error || "Couldn’t create the lesson.");
      router.push("/labs/" + data.workspace.id);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Couldn’t create the lesson.");
    }
  }
  return (
    <>
      <Button
        icon={Plus}
        size="sm"
        className="mt-2"
        onClick={() => dialog.current?.showModal()}
      >
        Create lesson
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="create-lesson-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="m-auto max-h-[90dvh] w-[min(92vw,480px)] rounded-2xl bg-white p-5 text-stone-900 shadow-2xl backdrop:bg-black/35"
      >
        <form onSubmit={create} className="space-y-4 text-sm">
          <div className="flex items-center justify-between">
            <h2 id="create-lesson-title" className="text-lg font-semibold">
              Create a course lesson
            </h2>
            <button
              type="button"
              aria-label="Close lesson setup"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          <label className="block font-medium">
            Course
            <select
              className={field}
              value={course.slug}
              onChange={(e) => setSlug(e.target.value)}
            >
              {courses.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.title}
                  {!item.published ? " · Unpublished" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium">
            Lesson title
            <input
              className={field}
              required
              pattern=".*\S.*"
              name="title"
              defaultValue={lesson.title}
              maxLength={140}
            />
          </label>
          <label className="block font-medium">
            Instructions
            <textarea
              name="instructions"
              className={field}
              rows={2}
              maxLength={5000}
              defaultValue={lesson.goal}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="font-medium">
              Pace
              <select className={field} name="pace">
                <option value="independent">Self-guided</option>
                <option value="guided">Educator guided</option>
              </select>
            </label>
            <label className="font-medium">
              Copilot assistance
              <select className={field} name="ai">
                {levels.map((level) => (
                  <option key={level} value={level}>
                    {levelText[level]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block font-medium">
            Default code view
            <select
              className={field}
              name="defaultCodeView"
              defaultValue={firstCodeView(project.board)}
            >
              <option value="blocks">Blocks</option>
              <option value="code">Code</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="visibility"
              value="live"
              checked={live}
              onChange={(e) => setLive(e.target.checked)}
            />{" "}
            Limit to live session participants
          </label>
          <div className="rounded-xl bg-stone-100 p-3 text-[13px] leading-5">
            <p className="font-semibold">Owner · {course.ownerName}</p>
            <p>
              {live ? "Live participants" : "Enrolled learners"} can open a copy
              of this project
              {project.programs
                ? ", including other language drafts,"
                : ""}{" "}
              {course.published
                ? "in this course"
                : "once this course is published"}
              . Personal notes stay here.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </Button>
            <Button loading={busy} variant="primary" type="submit">
              Create and open
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
