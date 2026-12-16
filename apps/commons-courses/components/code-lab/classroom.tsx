import { labModels, modelKeys } from "@/lib/code-lab/copilot-models";
import { feedSchema, type Feed } from "@/lib/code-lab/guidance";
import { FeedEditor } from "./feed-editor";
import { SketchPreview } from "./sketch-art";
import { useState } from "react";
import { Check, Copy, Pause, Play, Save, Send } from "lucide-react";
import { levelText } from "@/lib/code-lab/assistance";
import {
  levels,
  firstCodeView,
  toolLabels,
  toolEnabled,
  type LabTool,
  parts,
  pinName,
  type Project,
  type Room,
  type Settings,
  type Submission,
  type Work,
} from "@/lib/code-lab/project";
import { Button } from "@/components/ui/button";

export class ClassroomAccessError extends Error {}
export async function classroom<T>(
  id: string,
  body?: unknown,
  query = "",
): Promise<T> {
  const response = await fetch(
    "/api/lab-workspaces/" + encodeURIComponent(id) + "/studio" + query,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await response.json().catch(() => ({}));
  if ([401, 403, 404].includes(response.status))
    throw new ClassroomAccessError(data.error || "No access to this lab.");
  if (!response.ok)
    throw new Error(data.error || "The lab could not connect. Retry.");
  return data;
}

type Props = {
  room: Room;
  work: Work;
  output: string;
  reload: () => Promise<void>;
  load: (p: Project) => void;
  askReview?: (submission: Submission) => void;
  note: (s: string) => void;
};
export function Classroom({
  room,
  work,
  output,
  reload,
  load,
  note,
  askReview,
}: Props) {
  const { settings, manages } = room;
  const [feed, setFeed] = useState<Feed>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<Submission>();
  const [feedback, setFeedback] = useState("");
  const [draft, setDraft] = useState<string[] | null>(null);
  async function act(fn: () => Promise<void>, success: string) {
    setMessage("");
    setBusy(true);
    try {
      await fn();
      setMessage(success);
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }
  const configure = (patch: Partial<Settings>) =>
    act(async () => {
      await classroom(room.id, {
        type: "configure",
        revision: room.revision,
        settings: { ...settings, ...patch },
      });
      if (patch.steps) setDraft(null);
    }, "Class updated.");
  const save = (submit: boolean) =>
    act(
      async () => {
        await classroom(room.id, {
          type: "work",
          work,
          submit,
          output: output.slice(-2000),
        });
      },
      submit ? "Submitted for review." : "Draft saved.",
    );
  const open = (item: string) =>
    act(async () => {
      const submission = await classroom<Submission>(
        room.id,
        undefined,
        "?submission=" + item,
      );
      setReview(submission);
      setFeedback(submission.feedback?.text || "");
    }, "");
  return (
    <div className="space-y-3 text-xs leading-5">
      {message && (
        <div role="status" className="rounded-lg bg-stone-100 p-2">
          {message}
        </div>
      )}
      {manages ? (
        <>
          <p className="font-semibold">Class controls</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              icon={settings.paused ? Play : Pause}
              disabled={busy}
              onClick={() => void configure({ paused: !settings.paused })}
            >
              {settings.paused ? "Resume class" : "Pause class"}
            </Button>
            <Button
              size="sm"
              icon={Copy}
              onClick={() =>
                void act(
                  () => navigator.clipboard.writeText(location.href),
                  "Lab link copied.",
                )
              }
            >
              Link
            </Button>
          </div>
          <p>
            Attach this lab to a lesson or live activity. Classroom changes sync
            every few seconds.
          </p>
          <label className="block">
            Lesson pace
            <select
              className="w-full rounded-lg border p-2"
              value={settings.pace}
              disabled={busy}
              onChange={(e) =>
                void configure({ pace: e.target.value as Settings["pace"] })
              }
            >
              <option value="guided">I lead each step</option>
              <option value="independent">Self-guided</option>
            </select>
          </label>
          {settings.pace === "guided" && (
            <label className="block">
              Current class step
              <select
                className="w-full rounded-lg border p-2"
                value={settings.step}
                disabled={busy}
                onChange={(e) =>
                  void configure({ step: Number(e.target.value) })
                }
              >
                {settings.steps.map((s, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {s.slice(0, 48)}
                  </option>
                ))}
              </select>
              <p className="mt-2">{settings.steps[settings.step]}</p>
            </label>
          )}
          <label className="block">
            Default code view
            <select
              className="w-full rounded-lg border p-2"
              value={
                settings.defaultCodeView ??
                firstCodeView(settings.starter.board)
              }
              disabled={busy}
              onChange={(e) =>
                void configure({
                  defaultCodeView: e.target
                    .value as Settings["defaultCodeView"],
                })
              }
            >
              <option value="blocks">Blocks</option>
              <option value="code">Code</option>
            </select>
          </label>
          <p className="text-stone-500">
            Applies when the lesson opens. Learners can switch views at any
            time.
          </p>
          <label className="block">
            Maximum learner assistance
            <select
              className="w-full rounded-lg border p-2"
              disabled={busy}
              value={settings.ai}
              onChange={(e) =>
                void configure({ ai: e.target.value as Settings["ai"] })
              }
            >
              {levels.map((l) => (
                <option value={l} key={l}>
                  {levelText[l]}
                </option>
              ))}
            </select>
          </label>
          <details className="rounded-lg border border-stone-200 p-2.5">
            <summary className="mb-2 cursor-pointer font-medium">
              Lesson feed
            </summary>
            <FeedEditor
              lab
              canTutor={settings.ai !== "off"}
              feed={feed ?? settings.feed}
              change={setFeed}
              disabled={busy}
            />
            <Button
              size="sm"
              disabled={
                busy ||
                !feed ||
                !feedSchema.safeParse(feed).success ||
                (feed.mode === "tutor" && settings.ai === "off")
              }
              onClick={() => {
                if (feed) void configure({ feed });
              }}
            >
              Save feed
            </Button>
          </details>
          <details className="rounded-lg border border-stone-200 p-2.5">
            <summary className="cursor-pointer font-medium">
              Learner copilot models
            </summary>
            <p className="my-1 text-stone-500">
              Choose the models learners can use for chat and live tutoring.
              Keep one selected to set a single model.
            </p>
            {modelKeys.map((key) => {
              const choices = settings.copilotModels ?? modelKeys;
              const checked = choices.includes(key);
              return (
                <label className="flex items-center gap-2 py-1" key={key}>
                  <input
                    type="checkbox"
                    disabled={busy || (checked && choices.length === 1)}
                    checked={checked}
                    onChange={() =>
                      void configure({
                        copilotModels: modelKeys.filter((k) =>
                          k === key ? !checked : choices.includes(k),
                        ),
                      })
                    }
                  />
                  {labModels[key].label}
                </label>
              );
            })}
          </details>
          <details className="rounded-lg border border-stone-200 p-2.5">
            <summary className="cursor-pointer font-medium">
              Learner copilot tools
            </summary>
            <p className="mt-1 text-[11px] leading-4 text-stone-500">
              Set which actions learners may approve. Hints never change work.
              Running code also requires Build and run.
            </p>
            {Object.entries(toolLabels).map(([key, label]) => (
              <label
                key={key}
                className="mt-2 flex items-start gap-2 leading-4"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 accent-teal-700"
                  disabled={busy}
                  checked={toolEnabled(settings.tools, key as LabTool)}
                  onChange={(e) =>
                    void configure({
                      tools: { ...settings.tools, [key]: e.target.checked },
                    })
                  }
                />
                {label}
              </label>
            ))}
          </details>
          <p className="text-stone-500">
            Course and live session restrictions still apply.
          </p>
          <details className="border-y border-stone-200 py-2">
            <summary className="cursor-pointer font-semibold">
              Edit lesson steps
            </summary>
            {(draft || settings.steps).map((s, i) => (
              <textarea
                className="mt-2 w-full rounded-lg border p-2"
                key={i}
                aria-label={"Step " + (i + 1)}
                value={s}
                rows={4}
                maxLength={500}
                onChange={(e) =>
                  setDraft(
                    (draft || settings.steps).map((v, j) =>
                      i === j ? e.target.value : v,
                    ),
                  )
                }
              />
            ))}
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                disabled={(draft || settings.steps).length >= 10}
                onClick={() => setDraft([...(draft || settings.steps), ""])}
              >
                Add
              </Button>
              <Button
                size="sm"
                disabled={(draft || settings.steps).length === 1}
                onClick={() => setDraft((draft || settings.steps).slice(0, -1))}
              >
                Remove last
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !draft || draft.some((s) => !s.trim())}
                onClick={() =>
                  draft &&
                  void configure({
                    steps: draft,
                    step: Math.min(settings.step, draft.length - 1),
                  })
                }
              >
                Save steps
              </Button>
            </div>
          </details>
          <Button
            size="sm"
            icon={Save}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Share your current project as the class starter? Saved learner drafts will stay intact.",
                )
              )
                void configure({ starter: work.project });
            }}
          >
            Set as class starter
          </Button>
          <p className="text-stone-500">
            Learners already working can use Reset to load it.
          </p>
          <h3 className="border-t border-stone-200 pt-3 font-semibold">
            Submissions ({room.submissions?.length || 0})
          </h3>
          {room.submissions?.map((item) => (
            <button
              className="flex w-full items-center justify-between gap-2 rounded-lg bg-stone-100 p-2 text-left"
              key={item.id}
              disabled={busy}
              onClick={() => void open(item.id)}
            >
              <span className="min-w-0 truncate">
                {item.name}
                <br />
                {new Date(item.at).toLocaleString()}
              </span>
              {item.feedback &&
              new Date(item.feedback.at) >= new Date(item.at) ? (
                <Check size={14} />
              ) : (
                "Review"
              )}
            </button>
          ))}
          {review && (
            <div className="space-y-2 rounded-lg border border-teal-300 p-2">
              <strong>
                {review.name} · Step {review.work.step + 1}
              </strong>
              <p className="whitespace-pre-wrap break-words">
                {review.work.note}
              </p>
              {review.work.project.components.map((c, i) => (
                <div key={i}>
                  {parts[c.kind].name} ·{" "}
                  {c.pins
                    .map((n) =>
                      n === null
                        ? "Open"
                        : pinName(review.work.project.board, n),
                    )
                    .join(" / ")}
                </div>
              ))}
              {review.work.project.sketch && (
                <SketchPreview items={review.work.project.sketch} />
              )}
              {review.work.project.model && (
                <p>
                  {review.work.project.model.name} ·{" "}
                  {review.work.project.model.items.length} shapes
                </p>
              )}
              {askReview && (
                <button
                  className="w-full rounded-lg bg-slate-950 px-2 py-2 text-xs font-medium text-white"
                  onClick={() => askReview(review)}
                >
                  Review with copilot
                </button>
              )}
              {review.work.project.code && (
                <pre className="max-h-60 overflow-auto rounded bg-stone-900 p-2 text-white">
                  {review.work.project.code}
                </pre>
              )}
              <p>Reported output</p>
              <pre className="max-h-24 overflow-auto">
                {review.output || "No output"}
              </pre>
              <Button size="sm" onClick={() => load(review.work.project)}>
                Inspect a copy
              </Button>
              <textarea
                value={feedback}
                aria-label="Feedback"
                onChange={(e) => setFeedback(e.target.value)}
                className="w-full rounded-lg border p-2"
                placeholder="Give a next step"
                maxLength={1600}
                rows={3}
              />
              <Button
                size="sm"
                icon={Send}
                variant="primary"
                disabled={busy || !feedback.trim()}
                onClick={() =>
                  void act(async () => {
                    await classroom(room.id, {
                      type: "feedback",
                      id: review.id,
                      at: review.at,
                      text: feedback,
                    });
                    setReview(undefined);
                  }, "Feedback sent.")
                }
              >
                Send feedback
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <h3 className="font-semibold">Your work</h3>
          <p>
            Save a private draft or share your current project, notes and recent
            output with your educator.
          </p>
          <textarea
            className="w-full rounded-lg border p-2"
            aria-label="Reflection"
            placeholder="What did you try? What changed?"
            value={work.note}
            rows={5}
            maxLength={1600}
            onChange={(e) => note(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              icon={Save}
              disabled={busy || settings.paused}
              onClick={() => void save(false)}
            >
              Save draft
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={Send}
              disabled={busy || settings.paused}
              onClick={() => void save(true)}
            >
              {room.submittedAt ? "Resubmit" : "Submit"}
            </Button>
          </div>
          {room.submittedAt && (
            <p>Last submitted {new Date(room.submittedAt).toLocaleString()}</p>
          )}
          {room.feedback && (
            <div className="rounded-lg bg-teal-50 p-3">
              <strong>Educator feedback</strong>
              <p className="my-1 text-stone-500">
                {new Date(room.feedback.at).toLocaleString()}
              </p>
              <p className="whitespace-pre-wrap break-words">
                {room.feedback.text}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
