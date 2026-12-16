"use client";
import { feedLabels, videoSource, type Feed } from "@/lib/code-lab/guidance";

// This control is mounted only in educator authoring surfaces.
export function FeedEditor({
  feed,
  change,
  lab = false,
  canTutor = true,
  disabled = false,
}: {
  feed?: Feed;
  change: (next: Feed) => void;
  lab?: boolean;
  canTutor?: boolean;
  disabled?: boolean;
}) {
  function select(next: Feed) {
    change(
      next.mode === "off" || !feed?.placement
        ? next
        : { ...next, placement: feed.placement },
    );
  }
  const mode = feed?.mode ?? "off";
  const needsLink =
    mode === "recording" ||
    (mode === "live" && (!lab || feed?.url !== undefined));
  return (
    <fieldset
      className="space-y-2 rounded-lg border border-stone-200 bg-white p-3 text-xs leading-5 text-slate-800"
      disabled={disabled}
    >
      <label className="block font-medium">
        Learner feed
        <select
          aria-label="Learner feed"
          className="mt-1 w-full rounded-lg border bg-white p-2 font-normal"
          value={mode}
          onChange={(e) => {
            const mode = e.target.value as Feed["mode"];
            select(
              mode === "recording" || (!lab && mode === "live")
                ? { mode, url: "" }
                : { mode },
            );
          }}
        >
          {Object.entries(feedLabels).map(([value, label]) => (
            <option
              key={value}
              value={value}
              disabled={value === "tutor" && !canTutor}
            >
              {label}
            </option>
          ))}
        </select>
      </label>
      {lab && mode === "live" && (
        <label className="block font-medium">
          Live format
          <select
            aria-label="Live format"
            className="mt-1 w-full rounded-lg border bg-white p-2 font-normal"
            value={needsLink ? "broadcast" : "call"}
            onChange={(e) =>
              select(
                e.target.value === "broadcast"
                  ? { mode: "live", url: "" }
                  : { mode: "live" },
              )
            }
          >
            <option value="call">One-to-one help</option>
            <option value="broadcast">Class broadcast</option>
          </select>
        </label>
      )}
      {needsLink && (
        <label className="block font-medium">
          {mode === "live" ? "Live broadcast link" : "Recording link"}
          <input
            className="mt-1 w-full rounded-lg border p-2 font-normal"
            aria-label={
              mode === "recording" ? "Recording link" : "Live broadcast link"
            }
            type="url"
            required
            maxLength={2000}
            placeholder="https://"
            value={feed?.url ?? ""}
            onChange={(e) => select({ mode, url: e.target.value })}
          />
          <span
            className={
              "mt-1 block font-normal " +
              (feed?.url && !videoSource(feed.url)
                ? "text-red-700"
                : "text-stone-500")
            }
          >
            Use an HTTPS YouTube or Vimeo link
            {mode === "recording" ? ", or a direct MP4 or WebM file" : ""}. Use
            a link intended for the audience.
          </span>
        </label>
      )}
      {feed && mode !== "off" && (
        <label className="block font-medium">
          Start player
          <select
            aria-label="Start player"
            className="mt-1 w-full rounded-lg border bg-white p-2 font-normal"
            value={feed.placement ?? "floating"}
            onChange={(e) =>
              change({
                ...feed,
                placement: e.target.value as Feed["placement"],
              })
            }
          >
            <option value="floating">Floating over the workspace</option>
            <option value="guide">In the guide or instructions</option>
          </select>
        </label>
      )}
      <p className="text-[11px] leading-4 text-stone-500">
        {mode === "off"
          ? "Learners won’t see a lesson feed."
          : mode === "tutor"
            ? canTutor
              ? "Learners opt in to short, spoken or written hints. The tutor follows your copilot settings."
              : "Enable learner copilot assistance to use the tutor."
            : mode === "live" && !needsLink
              ? "Learners request a private call. They decide when to share their camera, microphone or screen."
              : "Learners can watch, move or close the player. Only educators can change its source."}
      </p>
    </fieldset>
  );
}
