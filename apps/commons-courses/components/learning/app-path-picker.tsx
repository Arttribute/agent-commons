import { RichTextRenderer } from "@/components/rich-text-renderer";
import type { AppPath } from "@/lib/app-paths";
import { cn } from "@/lib/utils";

export function AppPathPicker({
  paths,
  selected,
  onSelect,
  modules,
}: {
  paths: AppPath[];
  selected?: AppPath;
  onSelect: (path: AppPath) => void;
  modules: { description?: string; lessons: { duration: string }[] }[];
}) {
  return (
    <>
      <RichTextRenderer
        value={modules[0]?.description}
        className="mb-5 max-w-prose text-stone-700 leading-6"
      />
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-lg font-semibold tracking-tight">Choose your app</legend>
        <p className="mb-4 text-sm leading-relaxed text-stone-600">
          Pick the app you use. Follow its screenshots and exercises from start to finish.
        </p>
        {paths.map((path) => {
          const active = selected?.id === path.id;
          const minutes = path.lessonKeys.reduce((sum, key) => {
            const [mi, li] = key.split(":").map(Number);
            const duration = modules[mi].lessons[li].duration;
            return sum + (/^\d+\s*(min)?$/.test(duration) ? parseInt(duration, 10) : 0);
          }, 0);
          return (
            <label
              key={path.id}
              className={cn(
                "flex min-h-12 cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border px-3 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-stone-700 focus-within:ring-offset-2",
                active
                  ? "border-emerald-700 bg-emerald-50 text-emerald-950"
                  : "border-border bg-white hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name="workbook-app"
                aria-label={path.label}
                checked={active}
                onChange={() => onSelect(path)}
                className="size-4 shrink-0 accent-emerald-700"
              />
              <span className="font-medium">{path.label}</span>
              <span className="ml-auto text-xs text-stone-600">
                {path.lessonKeys.length} lessons{minutes ? ` · ${minutes} min` : ""}
              </span>
            </label>
          );
        })}
      </fieldset>
    </>
  );
}
