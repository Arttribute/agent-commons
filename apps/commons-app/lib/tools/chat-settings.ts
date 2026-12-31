// Decide which single control to offer locally. No model-generated arguments,
// messages or extracted values can configure the agent or authorize a change.
export type SettingsArea = "present" | "meetings" | "tools" | "routines" | "appearance" | "computer" | "settings";
type Turn = { role: string; content: string; timestamp?: string; isStreaming?: boolean };

function subject(text: string): SettingsArea | undefined {
  if (/\b(?:present|show|share)\b/i.test(text) && /\b(?:without me|on cue|your own computer|on your own|in my absence|automatically|autonomously)\b/i.test(text)) return "meetings";
  if (/\b(?:present|show|share|display)\b/i.test(text) && /\b(?:slides?|spreadsheet|deck|powerpoint|excel|browser|screen|presentation|in (?:the |my )?meeting)\b/i.test(text)) return "present";
  if (/\b(?:meetings?|notetaker|recall(?:\.ai)?|google meet|zoom|microsoft teams|conference calls?|video calls?)\b/i.test(text)) return "meetings";
  if (/\b(?:permissions?|approvals?|connectors?|tools?|integrations?|apps?|gmail|drive|calendar|sheets|slack|github|linear|canva|hubspot|discord|instagram|higgsfield|granola|fireflies|tl;dv|otter|mcp)\b/i.test(text)) return "tools";
  if (/\b(?:tasks?|reminders?|routines?|recurring|schedules?|every (?:day|morning|week|month|monday|weekday))\b/i.test(text)) return "routines";
  if (/\b(?:avatar|appearance|your look|agent colors?)\b/i.test(text)) return "appearance";
  if (/\b(?:agent computer|computer access|your computer|computer use|virtual machine)\b/i.test(text)) return "computer";
}

export function chatSettings(turns: Turn[]) {
  const recent = turns.slice(-16);
  const index = recent.findLastIndex(t => t.role === "human" || t.role === "user");
  if (index < 0 || recent.slice(index).some(t => t.isStreaming ||
      (t.role === "tool" && /connectorSetup|connectorReviewId|prepareConnector/i.test(t.content)))) return;
  const user = recent[index];
  const text = typeof user.content === "string" ? user.content.trim().slice(0, 700) : "";
  if (/\bwithout\b/i.test(text.replace(/\bwithout me\b/gi, ""))) return;
  if (!text || /(?:\b(?:do not|don['’]t|never mind|cancel that|no thanks|stop suggesting)\b|https?:\/\/|```)/i.test(text)) return;
  let area = subject(text);
  const setup = /\b(?:set ?up|configure|configuration|settings|preferences|defaults?|permissions?|customi[sz]e|enable|disable|connect|disconnect|reconnect|turn (?:on|off)|grant|revoke)\b/i.test(text);
  const specific = area === "present" ? /\b(?:share|present|show|display)\b/i : area === "meetings" ? /\b(?:join|invite|attend|schedule|create|transcribe|listen|speak|chime in|cancel|leave|present|share|show)\b/i :
    area === "routines" ? /\b(?:schedule|add|create|remind|manage|start|make)\b/i : undefined;
  const edit = /\b(?:edit|change|update|adjust|switch|modify|manage|show me)\b/i.test(text);
  if (!area && (edit || setup) && /\b(?:it|that|this|those|these|them|instead|same)\b/i.test(text)) {
    const previous = recent.slice(0, index).filter(t => ["human", "user"].includes(t.role)).slice(-2).reverse();
    area = previous.map(t => subject(t.content)).find(Boolean);
  }
  if (!area && /^(?:(?:please |can (?:you|i) )?(?:open |show (?:me )?|change |edit |configure |set up )?(?:my |your |this |agent )*(?:agent|settings|preferences|configuration|setup))[.?! ]*$/i.test(text) &&
      /\b(?:configure|set up|settings|preferences|configuration|setup)\b/i.test(text)) area = "settings";
  if (!area || !(setup || specific?.test(text) || (edit && (area !== "tools" || /\b(?:access|actions?|it|that|settings|permissions?|tools?|approvals?|integrations?)\b/i.test(text))))) return;
  return { area, turn: user.timestamp || String(index), goal: area === "tools" ? text : "" };
}
