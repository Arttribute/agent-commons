import type { Answer } from "./assistance.ts";
import type { Project } from "./project.ts";
import { coversInk } from "./sketch-design.ts";
import type { Creation } from "./studio-schema.ts";
import { guessPlan } from "./studio.ts";

// Never turn a question or an observation into an operation. No keywords
// alone authorize an edit. These hints only request a new proposal for review.
export function creativeRequest(message: string, p: Project) {
  const text = message.replace(/^\[[^\]]+\]\s*/, "").trim();
  if (
    /\b(don['’]?t|do not|without making|how (do|can|would|should) (i|we)|explain|just tell|what is|why|ideas? for|only suggest|do nothing)\b/i.test(
      text,
    )
  )
    return;
  if (
    !/\b(draw|change|enhance|improve|convert|transform|create|generate|turn|make|do|fix|polish|animate|redesign|refine|build|clean up|render|remix|wire|connect|implement|you decide)\b/i.test(
      text,
    )
  )
    return;
  const op = (target: Creation["target"]): Creation => ({ target });
  if (/\b(games?|playable|arcade)\b/i.test(text)) return op("game");
  if (/\b(web\s?(page|site)|landing page|html)\b/i.test(text)) return op("web");
  if (/\b(music|soundtrack|song|score for)\b/i.test(text))
    return { ...op("music"), prompt: text };
  if (/\b(audio|narration|voice.?over|speech)\b/i.test(text))
    return op("audio");
  if (/\b(video|storyboard|movie|clip)\b/i.test(text))
    return { ...op("video"), prompt: text };
  if (
    /\b(circuit|schematic|arduino|pico|walk|walking|drive|self.driving)\b/i.test(
      text,
    )
  )
    return { ...op("circuit"), plan: guessPlan(p, text) };
  if (/\b(3d|3-d|extrude|extrusion)\b/i.test(text)) return op("model");
  if (
    /\b(photo(real(istic)?)?|realistic (image|picture|render)|image (of|from)|render an? image)\b/i.test(
      text,
    )
  )
    return {
      ...op("image"),
      prompt:
        text + " Preserve the subject, pose and composition of the reference.",
    };
  if (
    /\b(enhance|improve|refine|redesign|polish|clean up|you decide|do (it|whatever))\b/i.test(
      text,
    )
  )
    return op("refine");
}
export function correction(answer: Answer, current: Project, op?: Creation) {
  const proposal = answer.proposal;
  if (op && !proposal)
    return "The previous response had no valid actionable proposal. Do the requested work now using the available JSON schema. Skip all confirmation questions.";
  if (!proposal) return;
  if (proposal.annotation || proposal.command) return;
  if (op && op.target !== "refine" && proposal.target !== op.target)
    return (
      "Use the create action with target " +
      op.target +
      " to fulfil this conversion request."
    );
  if (proposal.target) return;
  const before = current.sketch ?? [],
    after = proposal.project.sketch ?? [];
  if (coversInk(before, after))
    return "The proposed fill would hide most of the reference. Preserve its visible structure, remove the obstruction if relevant, and redesign its individual features.";
  if (op?.target === "refine" && before.length >= 3) {
    const changed = after.filter(
      (n) =>
        JSON.stringify(before.find((e) => e.id === n.id)) !== JSON.stringify(n),
    ).length;
    if (changed <= 1)
      return "One altered or added shape is insufficient. Improve multiple features of the actual drawing with a coherent set of editable details.";
  }
}
