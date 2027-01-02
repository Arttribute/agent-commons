"use client";

import { useState } from "react";
import { CodeView } from "@/components/code/code-view";
import { cn } from "@/lib/utils";
import { CopyButton } from "./ui";

export type Sample = { id: string; label: string; language: "bash" | "json" | "python" | "typescript"; code: string };

export function Code({ code, language, className }: { code: string; language: Sample["language"]; className?: string; wrap?: boolean }) {
  return <CodeView code={code} language={language} dark numbers={false} className={className} />;
}

const CHOICE = "commons-code-language";

/** The same call in the languages people use. The choice is kept between pages. */
export function Samples({ samples, className, title }: { samples: Sample[]; className?: string; title?: string }) {
  const [picked, setPicked] = useState(() => (typeof window === "undefined" ? "" : window.localStorage.getItem(CHOICE) ?? ""));
  const sample = samples.find((item) => item.id === picked) ?? samples[0];
  if (!sample) return null;
  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-xl bg-stone-950 text-stone-100 dark:border dark:border-border", className)}>
      <div className="flex shrink-0 items-center gap-1 border-b border-white/10 px-2 py-1.5">
        {title && samples.length < 2 && <span className="px-2 text-xs text-[#a8a29e]">{title}</span>}
        {samples.length > 1 && samples.map((item) => (
          <button key={item.id} type="button" aria-pressed={item.id === sample.id}
            onClick={() => { setPicked(item.id); window.localStorage.setItem(CHOICE, item.id); }}
            className={cn("h-7 rounded-md px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50",
              item.id === sample.id ? "bg-white/15 text-[#fafaf9]" : "text-[#a8a29e] hover:text-[#fafaf9]")}
            style={item.id === sample.id ? { backgroundColor: "rgb(255 255 255 / 0.14)" } : undefined}>{item.label}</button>
        ))}
        <CopyButton value={sample.code} label="Copy code" className="ml-auto text-[#a8a29e] hover:bg-white/10 hover:text-[#fafaf9]" />
      </div>
      <div className="min-h-0 overflow-auto overscroll-contain"><Code code={sample.code} language={sample.language} /></div>
    </div>
  );
}
