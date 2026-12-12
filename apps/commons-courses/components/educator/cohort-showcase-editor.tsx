"use client";
import type { CourseCohort } from "@/lib/course-cohorts";
type Showcase = NonNullable<CourseCohort["showcase"]>;

export function CohortShowcaseEditor({
  value,
  onChange,
}: {
  value?: Showcase;
  onChange: (value: Showcase) => void;
}) {
  const showcase = value || {
    title: "Made by our teams",
    summary: "",
    published: false,
    items: [],
  };
  const input = "w-full rounded-lg border bg-background px-3 py-2";
  function updateItem(index: number, key: string, value: string) {
    onChange({
      ...showcase,
      items: showcase.items.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    });
  }
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary>Project showcase</summary>
      <p className="my-3 text-muted-foreground">
        Use team names. Publish work that has been approved for sharing.
        Published showcases have their own link and can be displayed on a
        programme page.
      </p>
      <div className="space-y-3">
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={showcase.published}
            onChange={(e) =>
              onChange({ ...showcase, published: e.target.checked })
            }
          />
          Publish this showcase
        </label>
        <label className="block space-y-1">
          <span>Showcase title</span>
          <input
            className={input}
            value={showcase.title}
            onChange={(e) => onChange({ ...showcase, title: e.target.value })}
          />
        </label>
        <label className="block space-y-1">
          <span>Introduction</span>
          <textarea
            className={input}
            value={showcase.summary}
            onChange={(e) => onChange({ ...showcase, summary: e.target.value })}
          />
        </label>
        {showcase.items.map((item, index) => (
          <div key={item.id} className="space-y-3 rounded-lg border p-3">
            <div className="flex justify-between">
              <span>Project {index + 1}</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...showcase,
                    items: showcase.items.filter((_, i) => i !== index),
                  })
                }
              >
                Remove
              </button>
            </div>
            <label className="block space-y-1">
              <span>Project type</span>
              <select
                className={input}
                value={item.kind}
                onChange={(e) => updateItem(index, "kind", e.target.value)}
              >
                {["game", "app", "comic", "film", "other"].map((kind) => (
                  <option key={kind}>{kind}</option>
                ))}
              </select>
            </label>
            {[
              ["title", "Project title"],
              ["team", "Team name"],
              ["description", "What they made"],
              ["url", "Project link"],
              ["coverImageUrl", "Cover image link"],
              ["controls", "How to play or use it"],
            ].map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <span>{label}</span>
                <input
                  className={input}
                  type={
                    key === "url" || key === "coverImageUrl" ? "url" : "text"
                  }
                  value={item[key as keyof typeof item]}
                  onChange={(e) => updateItem(index, key, e.target.value)}
                />
              </label>
            ))}
          </div>
        ))}
        <button
          type="button"
          className="underline"
          onClick={() =>
            onChange({
              ...showcase,
              items: [
                ...showcase.items,
                {
                  id: "project-" + crypto.randomUUID(),
                  title: "",
                  team: "",
                  description: "",
                  kind: "game",
                  url: "",
                  coverImageUrl: "",
                  controls: "",
                },
              ],
            })
          }
        >
          Add project
        </button>
      </div>
    </details>
  );
}
