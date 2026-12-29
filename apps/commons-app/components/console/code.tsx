"use client";

import { useEffect, useState } from "react";
import { PrismLight } from "react-syntax-highlighter";
import bash from "react-syntax-highlighter/dist/esm/languages/prism/bash";
import json from "react-syntax-highlighter/dist/esm/languages/prism/json";
import python from "react-syntax-highlighter/dist/esm/languages/prism/python";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { cn } from "@/lib/utils";
import { CopyButton } from "./ui";

PrismLight.registerLanguage("bash", bash);
PrismLight.registerLanguage("json", json);
PrismLight.registerLanguage("python", python);
PrismLight.registerLanguage("typescript", typescript);

export type Sample = { id: string; label: string; language: "bash" | "json" | "python" | "typescript"; code: string };

export function Code({ code, language, className, wrap }: { code: string; language: Sample["language"]; className?: string; wrap?: boolean }) {
  // Colours are added in the browser. The server sends the same text without them.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) return <pre className={cn("m-0 overflow-x-auto px-4 py-3.5 font-mono text-[12.5px] leading-[1.65]", wrap && "whitespace-pre-wrap break-words", className)}><code>{code}</code></pre>;
  return (
    <PrismLight language={language} style={oneDark} PreTag="div" wrapLongLines={wrap}
      className={cn("!m-0 !bg-transparent", className)}
      customStyle={{ padding: "14px 16px", fontSize: 12.5, lineHeight: 1.65, background: "transparent", textShadow: "none" }}
      codeTagProps={{ style: { fontFamily: "var(--font-geist-mono), ui-monospace, monospace", background: "transparent", textShadow: "none" } }}>
      {code}
    </PrismLight>
  );
}

const CHOICE = "commons-code-language";

/** The same call in the languages people use. The choice is kept between pages. */
export function Samples({ samples, className, title }: { samples: Sample[]; className?: string; title?: string }) {
  const [picked, setPicked] = useState(() => (typeof window === "undefined" ? "" : window.localStorage.getItem(CHOICE) ?? ""));
  const sample = samples.find((item) => item.id === picked) ?? samples[0];
  if (!sample) return null;
  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-xl bg-stone-950 dark:bg-background text-stone-100 dark:border dark:border-border", className)}>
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
