import { AudioLines, Smile, Bot, Clapperboard, Database, Image, ListChecks, MessageSquareText, Monitor, Volume2, type LucideIcon } from "lucide-react";
import type { DocsTopic } from "@/lib/docs";

export type PlayId = "chat" | "images" | "video" | "speech" | "live" | "presence" | "checks" | "agents" | "computers" | "storage";

/** Everything a developer can try, in the order the tabs show it. */
export const playgrounds: { id: PlayId; label: string; title: string; text: string; icon: LucideIcon; words: string; docs: DocsTopic }[] = [
  { id: "chat", docs: "chat", label: "Chat", title: "Chat with a model", text: "Compare models side by side, with images, tools and structured answers.", icon: MessageSquareText, words: "language text completion tools json" },
  { id: "images", docs: "images", label: "Images", title: "Make an image", text: "Write a prompt or edit a picture, and see the price first.", icon: Image, words: "picture generate edit" },
  { id: "video", docs: "video", label: "Video", title: "Make a video", text: "Turn words or a picture into a short clip.", icon: Clapperboard, words: "film clip animate" },
  { id: "speech", docs: "voice", label: "Voice and music", title: "Voices, recordings and music", text: "Read text aloud, turn a recording into text, or compose a clip.", icon: Volume2, words: "speech transcribe tts music audio" },
  { id: "live", docs: "live", label: "Live call", title: "Have a live call", text: "Talk with a voice that listens, answers and can be interrupted.", icon: AudioLines, words: "realtime voice conversation" },
  { id: "presence", docs: "presence", label: "Presence", title: "Animate a character", text: "Try expressions, voice states and tool activity with the Presence SDK.", icon: Smile, words: "character face emotion avatar sandbox sdk" },
  { id: "checks", docs: "checks", label: "Checks", title: "Check a text", text: "Ask yes or no questions about a text in well under a second.", icon: ListChecks, words: "moderation decisions classify" },
  { id: "agents", docs: "agents", label: "Agents", title: "Run an agent", text: "Watch an agent think, use its tools and answer.", icon: Bot, words: "assistant tools stream" },
  { id: "computers", docs: "computers", label: "Computers", title: "Use a computer", text: "Wake an agent's own Linux computer, run commands and open pages.", icon: Monitor, words: "sandbox terminal browser vm" },
  { id: "storage", docs: "storage", label: "Storage", title: "Store files", text: "Keep private images and videos for your app.", icon: Database, words: "files upload objects" },
];
