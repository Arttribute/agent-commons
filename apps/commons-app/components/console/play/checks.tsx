"use client";

import { useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { checkSamples } from "../models/samples";
import { Field } from "../ui";
import { useKept, usePlayCall, useRun, type Receipt } from "./call";
import { ErrorNote, PlayFrame, ReceiptLine, SideNote } from "./parts";
import type { PlayProps } from "./playground";

type Question = { id: string; ask: string };
type Result = { answers: { ask: string; chance: number }[]; receipt: Receipt };
const sets: { label: string; input: string; questions: string[] }[] = [
  { label: "Sort a support message", input: "Hi, I was charged twice this month and I need it sorted before Friday.", questions: ["Is this about a payment?", "Does the person need help soon?", "Is the person angry?"] },
  { label: "Moderate a comment", input: "You people are useless. Go back to where you came from.", questions: ["Does this insult someone?", "Does this attack a person for who they are?", "Does this threaten anyone?"] },
  { label: "Route a question", input: "Can you show me how to export my invoices to a spreadsheet?", questions: ["Is this a question about how to use the product?", "Is this a sales question?", "Is this a bug report?"] },
];
const make = (asks: string[]) => asks.map((ask) => ({ id: crypto.randomUUID(), ask }));
/** A short name for the API, made from the question itself. */
function nameOf(ask: string, at: number) {
  const words = ask.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter((word) => word && !/^(is|are|does|do|this|the|a|an|it|about|to|of|person|someone|anyone|for|who|they|need)$/.test(word));
  return (words.slice(0, 2).join("_") || `question_${at + 1}`).slice(0, 40);
}

export function ChecksPlay({ project, catalog }: PlayProps) {
  const call = usePlayCall(project.id);
  const { busy, error, run } = useRun();
  const [input, setInput] = useKept(`checks-input:${project.id}`, sets[0].input);
  const [questions, setQuestions] = useKept<Question[]>(`checks:${project.id}`, () => make(sets[0].questions));
  const [result, setResult] = useKept<Result | null>(`checks-result:${project.id}`, null);
  const last = useRef<HTMLInputElement>(null);
  const model = catalog.models.find((item) => item.kind === "decisions");
  const asked = questions.filter((question) => question.ask.trim());
  const names = new Map<string, number>();
  const body = {
    input: input.trim() || sets[0].input,
    questions: asked.map((question, i) => {
      const name = nameOf(question.ask, i);
      const seen = names.get(name) ?? 0;
      names.set(name, seen + 1);
      return { name: seen ? `${name}_${seen + 1}` : name, instructions: question.ask.trim() };
    }),
  };
  const go = () => run(async (signal) => {
    const started = performance.now();
    const response = await call("runtime/decisions", { method: "POST", body: JSON.stringify(body), signal });
    const { data } = (await response.json()) as { data: { probabilities: Record<string, number>; usage?: { inputTokens: number } } };
    const price = model?.prices[0]?.usd ?? 0;
    setResult({
      answers: body.questions.map((question) => ({ ask: question.instructions, chance: data.probabilities[question.name] ?? 0 })),
      receipt: { requestId: response.headers.get("x-request-id"), ms: performance.now() - started, usd: data.usage ? (data.usage.inputTokens / 1e6) * price : undefined },
    });
  });

  return (
    <PlayFrame kind="checks" code={checkSamples(body)}
      settings={<>
        <Field label="Examples"><div className="space-y-2">{sets.map((set) => <button key={set.label} type="button" className="block w-full rounded-lg border border-border bg-white px-3 py-2 text-left text-sm text-stone-600 transition-colors hover:bg-accent hover:text-foreground" onClick={() => { setInput(set.input); setQuestions(make(set.questions)); setResult(null); }}>{set.label}</button>)}</div></Field>
        <SideNote>Each answer is a chance from 0 to 100%. Pick your own line: act above 80% when a mistake is cheap, and ask a person when it is not.</SideNote>
        <SideNote>Up to eight questions share one call, so a longer list costs little more.</SideNote>
      </>}>
      <form className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 sm:px-8" onSubmit={(event) => { event.preventDefault(); void go(); }}>
        <div className="mx-auto max-w-2xl space-y-6">
          <Field label="Text to check" htmlFor="check-input"><Textarea id="check-input" rows={4} maxLength={20_000} className="rounded-xl bg-white text-base leading-7 sm:text-sm sm:leading-6" value={input} onChange={(event) => setInput(event.target.value)} /></Field>
          <div>
            <Field label="Yes or no questions">{null}</Field>
            <ul className="space-y-2">{questions.map((question, i) => (
              <li key={question.id} className="flex items-center gap-2">
                <Input ref={i === questions.length - 1 ? last : undefined} aria-label={`Question ${i + 1}`} className="h-9 rounded-lg bg-white" value={question.ask} placeholder="Is this about a refund?" onChange={(event) => setQuestions((now) => now.map((item) => (item.id === question.id ? { ...item, ask: event.target.value } : item)))} />
                <button type="button" aria-label={`Remove question ${i + 1}`} disabled={questions.length === 1} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30" onClick={() => setQuestions((now) => now.filter((item) => item.id !== question.id))}><Trash2 className="h-4 w-4" strokeWidth={1.75} /></button>
              </li>
            ))}</ul>
            <div className="mt-3 flex items-center justify-between">
              <Button type="button" variant="ghost" size="sm" className="h-8 rounded-lg px-2 text-muted-foreground" disabled={questions.length >= 8} onClick={() => { setQuestions((now) => [...now, { id: crypto.randomUUID(), ask: "" }]); setTimeout(() => last.current?.focus()); }}><Plus strokeWidth={1.75} />Add a question</Button>
              <Button type="submit" className="h-9 rounded-lg" disabled={busy || !input.trim() || !asked.length}>{busy ? "Checking" : "Check"}</Button>
            </div>
          </div>
          {error && <ErrorNote error={error} />}
          {result && <section aria-label="Answers" className="rounded-xl border border-border bg-white p-5 shadow-card">
            <ul className="space-y-4">{result.answers.map((answer) => {
              const percent = Math.round(answer.chance * 100);
              return <li key={answer.ask}><div className="flex items-baseline justify-between gap-4 text-sm"><span>{answer.ask}</span><span className="shrink-0 font-medium tabular-nums">{percent}%</span></div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#257de0] transition-[width] duration-500 dark:bg-[#338ced]" style={{ width: `${Math.max(1, percent)}%` }} /></div></li>;
            })}</ul>
            <ReceiptLine receipt={result.receipt} className="mt-5 border-t border-border pt-4" />
          </section>}
        </div>
      </form>
    </PlayFrame>
  );
}
