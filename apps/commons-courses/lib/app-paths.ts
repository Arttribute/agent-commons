import { lessonCompletionProgress } from "./certificate-policy.ts";

/** Keys use the same original module:lesson coordinates as enrolment and links. */
export type AppPath = {
  id: string;
  label: string;
  lessonKeys: string[];
};

type Course = {
  modules: { lessons: unknown[] }[];
  appPaths?: AppPath[];
};

/** Use the ordinary course if a curriculum edit has left the paths incomplete. */
export function courseAppPaths(course: Course): AppPath[] {
  const paths = course.appPaths;
  if (!paths || paths.length < 2) return [];
  const modules = course.modules.map((mod, mi) => mod.lessons.map((_, li) => `${mi}:${li}`));
  const keys = modules.flat();
  const covered = new Set<string>();
  const ids = new Set<string>();
  for (const path of paths) {
    if (!path.label || !/^[a-z0-9-]+$/.test(path.id) || ids.has(path.id)) return [];
    ids.add(path.id);
    const selected = new Set(path.lessonKeys);
    if (!selected.has("0:0") || selected.size !== path.lessonKeys.length) return [];
    if (modules.some((group) => !group.some((key) => selected.has(key)))) return [];
    const ordered = keys.filter((key) => selected.has(key));
    if (path.lessonKeys.some((key, i) => key !== ordered[i])) return [];
    for (const key of selected) covered.add(key);
  }
  return covered.size === keys.length ? paths : [];
}

/** Old lesson links can identify an app even without an explicit choice. */
export function resolveAppPath(
  paths: AppPath[],
  key: string,
  requested?: string | null,
  saved?: string | null,
) {
  const available = paths.filter((path) => path.lessonKeys.includes(key));
  return (
    available.find((path) => path.id === requested) ??
    available.find((path) => path.id === saved) ??
    (available.length === 1 ? available[0] : undefined)
  );
}

export function lessonForApp(path: AppPath, current: string) {
  if (path.lessonKeys.includes(current)) return current;
  const modulePrefix = current.split(":")[0] + ":";
  return path.lessonKeys.find((key) => key.startsWith(modulePrefix)) ?? "0:0";
}

export function appPathProgress(path: AppPath, completed: string[]) {
  const count = path.lessonKeys.filter((key) => completed.includes(key)).length;
  return count === path.lessonKeys.length
    ? 100
    : Math.min(99, lessonCompletionProgress(count, path.lessonKeys.length));
}

/** One complete path earns completion. Mixing apps cannot add up to a pass. */
export function courseLessonProgress(course: Course, completed: string[], source?: string) {
  const paths = courseAppPaths(course);
  if (paths.length && source !== "certificate") {
    return Math.max(...paths.map((path) => appPathProgress(path, completed)));
  }
  const total = course.modules.reduce((sum, mod) => sum + mod.lessons.length, 0);
  return lessonCompletionProgress(completed.length, total, source);
}
