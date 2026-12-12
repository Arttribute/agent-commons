"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function CohortFilter({
  cohorts,
  selected,
}: {
  cohorts: { id: string; title: string }[];
  selected?: string;
}) {
  const router = useRouter(),
    pathname = usePathname(),
    query = useSearchParams();
  if (!cohorts.length) return null;
  return (
    <label className="mb-5 flex items-center gap-3 text-sm">
      Cohort
      <select
        aria-label="Cohort"
        className="rounded-lg border bg-background px-3 py-2"
        value={selected || "all"}
        onChange={(e) => {
          const next = new URLSearchParams(query.toString());
          if (e.target.value) next.set("cohort", e.target.value);
          else next.delete("cohort");
          router.push(pathname + "?" + next.toString());
        }}
      >
        <option value="all">All cohorts</option>
        {cohorts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
    </label>
  );
}
