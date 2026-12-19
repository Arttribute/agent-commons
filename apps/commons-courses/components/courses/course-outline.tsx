"use client";

import { useState } from "react";
import Link from "next/link";
import type { AppPath } from "@/lib/app-paths";
import { AppPathPicker } from "@/components/learning/app-path-picker";
import {
  ChevronDown,
  ChevronRight,
  Lock,
  PlayCircle,
  CheckCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { stripRichTextHtml } from "@/lib/rich-text";

interface Lesson {
  title: string;
  duration: string;
  description?: string;
  isFree: boolean;
}

interface Module {
  title: string;
  description?: string;
  lessons: Lesson[];
}

interface CourseOutlineProps {
  modules: Module[];
  enrolled?: boolean;
  completedLessons?: string[];
  appPaths?: AppPath[];
  courseSlug?: string;
}

export function CourseOutline({
  modules,
  enrolled,
  completedLessons = [],
  appPaths = [],
  courseSlug,
}: CourseOutlineProps) {
  const [selected, setSelected] = useState<AppPath>();
  const [openModules, setOpenModules] = useState<Set<number>>(new Set([0]));

  const toggle = (i: number) => {
    setOpenModules((prev) => {
      const next = new Set(prev);
      if (next.has(i)) {
        next.delete(i);
      } else {
        next.add(i);
      }
      return next;
    });
  };

  return (
    <div className="space-y-2">
      {appPaths.length > 0 ? (
        <div className="mb-6">
          <AppPathPicker paths={appPaths} modules={modules} selected={selected} onSelect={setSelected} />
          {selected && courseSlug && (enrolled || modules[0].lessons[0].isFree) ? (
            <Link
              className="mt-3 inline-flex rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white"
              href={`/courses/${courseSlug}/learn?app=${selected.id}`}
            >
              Start with {selected.label}
            </Link>
          ) : null}
        </div>
      ) : null}
      {modules.map((module, i) => {
        const lessons = module.lessons.map((lesson, j) => ({ lesson, j }))
          .filter(({ j }) => !appPaths.length || selected?.lessonKeys.includes(`${i}:${j}`));
        return (
          <div
            key={i}
            className="overflow-hidden rounded-lg border border-slate-200"
          >
            <button
              disabled={!lessons.length}
              onClick={() => toggle(i)}
              className="w-full min-w-0 flex items-center justify-between px-5 py-4 bg-white hover:bg-slate-50 transition-colors text-left"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="text-xs font-semibold tabular-nums w-6 flex-shrink-0 text-slate-900">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {module.title}
                  </p>
                  {module.description && !(i === 0 && appPaths.length) && (
                    <p className="text-xs text-slate-400 mt-0.5 hidden truncate sm:block">
                      {stripRichTextHtml(module.description)}
                    </p>
                  )}
                </div>
              </div>
              {lessons.length > 0 ? (
                <div className="flex items-center gap-3 flex-shrink-0 ml-4">
                  <span className="text-xs text-slate-400">
                    {lessons.length} {lessons.length === 1 ? "lesson" : "lessons"}
                  </span>
                  {openModules.has(i) ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </div>
              ) : null}
            </button>

            {lessons.length > 0 && openModules.has(i) && (
              <div className="border-t border-slate-100">
                {lessons.map(({ lesson, j }) => {
                  const lessonKey = `${i}-${j}`;
                  const isCompleted = completedLessons.includes(lessonKey);
                  const canAccess = enrolled || lesson.isFree;

                  return (
                    <div
                      key={j}
                      className={cn(
                        "flex items-center gap-3 px-5 py-3.5 border-b border-slate-50 last:border-0",
                        canAccess
                          ? "cursor-pointer hover:bg-lime-50/40"
                          : "opacity-60"
                      )}
                    >
                      <div className="flex-shrink-0">
                        {isCompleted ? (
                          <CheckCircle className="h-4 w-4 text-emerald-500" />
                        ) : canAccess ? (
                          <PlayCircle className="h-4 w-4 text-slate-700" />
                        ) : (
                          <Lock className="h-4 w-4 text-slate-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-slate-700 truncate">
                          {lesson.title}
                        </p>
                        {lesson.description && (
                          <p className="text-xs text-slate-400 truncate hidden sm:block">
                            {stripRichTextHtml(lesson.description)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {lesson.isFree && !enrolled && (
                          <span className="text-[10px] font-medium text-emerald-600 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                            Preview
                          </span>
                        )}
                        <span className="text-xs text-slate-400 tabular-nums">
                          {lesson.duration}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
