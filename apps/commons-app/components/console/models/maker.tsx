import { cn } from "@/lib/utils";

/** Marks drawn in one dark ink need turning over on a dark page. */
const marks: Record<string, { file: string; dark?: boolean }> = {
  openai: { file: "openai-icon", dark: true },
  anthropic: { file: "claude-icon" },
  google: { file: "google-icon" },
  meta: { file: "meta-icon" },
  mistral: { file: "mistral-ai-icon" },
  qwen: { file: "qwen-icon" },
  deepseek: { file: "deepseek-icon" },
  bytedance: { file: "bytedance" },
  kling: { file: "kuaishou" },
};

export function MakerIcon({ maker, size = 18, className }: { maker: string; size?: number; className?: string }) {
  const mark = marks[maker];
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      {mark
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={`/brand-icons/${mark.file}.svg`} alt="" className={cn("max-h-full max-w-full", mark.dark && "dark:invert")} />
        : <span className="h-2 w-2 rounded-full bg-current" />}
    </span>
  );
}
