/**
 * What an app spends on, in the order charts stack it. A group keeps its color
 * whichever of the others are on screen. The colors are a set that people with
 * color blindness can tell apart when neighbors touch, in both themes.
 */
export const groups = [
  { id: "answers", label: "Answers", color: "bg-[#257de0] dark:bg-[#338ced]" },
  { id: "voice", label: "Voice", color: "bg-[#f47230] dark:bg-[#e76624]" },
  { id: "media", label: "Pictures and video", color: "bg-[#00b894] dark:bg-[#00a888]" },
  { id: "decisions", label: "Checks", color: "bg-[#f2a600] dark:bg-[#d28e05]" },
  { id: "computers", label: "Computers", color: "bg-[#ee7fac] dark:bg-[#e24d8b]" },
  { id: "storage", label: "Storage", color: "bg-[#008a17] dark:bg-[#0aac23]" },
  { id: "search", label: "Web search", color: "bg-[#6a4ce2] dark:bg-[#9887ef]" },
  { id: "other", label: "Other", color: "bg-stone-400 dark:bg-stone-500" },
] as const;
export type GroupId = (typeof groups)[number]["id"];

const services: Record<string, [GroupId, string]> = {
  answers: ["answers", "Answers"],
  realtime: ["voice", "Live calls"],
  text_to_speech: ["voice", "Speech"],
  transcription: ["voice", "Transcription"],
  image_generation: ["media", "Pictures"],
  video_generation: ["media", "Video"],
  music_generation: ["media", "Music"],
  media_analysis: ["media", "Looking at media"],
  runtime_decisions: ["decisions", "Checks"],
  decisions: ["decisions", "Checks"],
  computer_use: ["computers", "Computers"],
  storage: ["storage", "Storage"],
  transfer: ["storage", "Downloads from storage"],
  web_search: ["search", "Web search"],
};

export const groupOf = (service: string): GroupId => services[service]?.[0] ?? "other";
export const serviceName = (service: string) =>
  services[service]?.[1] ?? (service.charAt(0).toUpperCase() + service.slice(1)).replaceAll("_", " ");

const reasons: Record<string, string> = {
  app_rate_limit: "Too many requests in a minute",
  user_rate_limit: "One person sent too many requests",
  app_busy: "Too many answers at once",
  user_busy: "One person had too many answers at once",
  app_budget_reached: "Monthly budget reached",
  person_out_of_credits: "Person out of app credits",
  insufficient_credits: "Balance too low",
  overloaded: "Agent Commons was busy",
};
export const refusalName = (reason: string) => reasons[reason] ?? "Another reason";
