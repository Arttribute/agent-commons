"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { AudioLines, Check, ChevronLeft, FileText, Image, Play, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, rate } from "@/components/developers/kit";
import type { CatalogModel } from "@/lib/catalog";
import { creditLabel } from "@/lib/studio-pricing";
import { docsUrl, type DocsTopic } from "@/lib/docs";
import { Samples } from "../code";
import { CopyButton, Tag } from "../ui";
import { accessNote, kindOf, playHref, tiers, unitText } from "./kinds";
import { MakerIcon } from "./maker";
import { modelSamples } from "./samples";

const carries = { text: ["Text", FileText], image: ["Images", Image], audio: ["Audio", AudioLines], video: ["Video", Video], probabilities: ["Probabilities", Check] } as const;
const featureNames: Record<string, { label: string; text: string }> = {
  streaming: { label: "Streaming", text: "Send the answer as it is written." },
  tools: { label: "Tools", text: "Ask your code to do something and use the result." },
  json: { label: "JSON output", text: "Return data that matches your schema." },
  reasoning: { label: "Reasoning", text: "Think before answering. You choose how much." },
  caching: { label: "Prompt caching", text: "Repeated context costs less, with nothing to set up." },
};
const guides: Record<CatalogModel["kind"], DocsTopic> = {
  text: "chat", image: "images", video: "video", music: "music",
  speech: "speech", transcription: "transcription", live: "live", decisions: "checks",
};

const settingsGuides: Partial<Record<CatalogModel["kind"], DocsTopic>> = {
  text: "chatSettings", image: "mediaRequest", video: "mediaRequest", music: "mediaRequest", live: "liveOptions",
};

export function ModelDetail({ model, others, link, play }: {
  model: CatalogModel; others: CatalogModel[]; link: (path: string) => string;
  /** Where "Try it" goes. The public page sends people to sign in first. */
  play: (path: string) => string;
}) {
  const kind = kindOf(model.kind);
  const note = accessNote[model.access];
  const ready = model.access === "ready";
  const example = model.studioCredits;
  const creditGuide = useRef<HTMLElement>(null);
  // On a first visit the router can resolve the fragment before this
  // suspended model page mounts. Land on the explanation once it's here.
  useEffect(() => {
    const section = creditGuide.current;
    if (!section || window.location.hash !== "#studio-credits") return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  }, [model.id, example]);
  return (
    <div className="space-y-5">
      <Link href={link("")} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" strokeWidth={1.75} />All models</Link>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-white shadow-card"><MakerIcon maker={model.maker} size={24} /></span>
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-xl font-medium tracking-tight">{model.name}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">{model.makerName}{model.host && <span>on {model.host}</span>}<span aria-hidden>·</span>{kind.label}<span aria-hidden>·</span>{tiers[model.tier]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" className="h-9 rounded-lg bg-white"><a href={docsUrl(guides[model.kind])} target="_blank" rel="noreferrer">Read the guide</a></Button>
          {ready && <Button asChild className="h-9 rounded-lg"><Link href={play(playHref(model))}><Play strokeWidth={1.75} />Try it</Link></Button>}
        </div>
      </div>
      <p className="max-w-2xl text-sm leading-6 text-stone-600">{model.description}</p>
      {note && <p className="max-w-2xl rounded-xl border border-border bg-white px-4 py-3 text-sm leading-6 shadow-card">{note.text}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-5">
          {ready ? <Samples samples={modelSamples(model)} className="max-h-[30rem]" />
            : <Panel title="How to use it"><p className="text-sm leading-6 text-muted-foreground">Create an agent, choose {model.name} as its model{model.access === "own_key" ? ` and add your ${model.host ?? model.makerName} key` : " and connect your computer"}. Then call the agent from your app.</p></Panel>}
          {model.features.length > 0 && (
            <Panel title="What it can do">
              <ul className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {model.features.map((feature) => {
                  const known = featureNames[feature];
                  return (
                    <li key={feature} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
                      <span>{known?.label ?? feature[0].toUpperCase() + feature.slice(1)}{known && <span className="block text-xs leading-5 text-muted-foreground">{known.text}</span>}</span></li>
                  );
                })}
              </ul>
            </Panel>
          )}
          {model.settings && model.settings.length > 0 && (
            <Panel title="Settings" docs={settingsGuides[model.kind] ?? guides[model.kind]} hint="Send these in settings. Anything you leave out uses the default." className="pb-2">
              <div className="-mx-5 overflow-x-auto"><table className="w-full min-w-[30rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th scope="col" className="px-5 pb-2 font-normal">Name</th><th scope="col" className="pb-2 pr-4 font-normal">Values</th><th scope="col" className="px-5 pb-2 font-normal">Default</th></tr></thead>
                <tbody>{model.settings.map((setting) => (
                  <tr key={setting.key} className="border-t border-border align-top"><td className="px-5 py-2.5 font-mono text-xs">{setting.key}</td>
                    <td className="py-2.5 pr-4 text-muted-foreground">{setting.options ? setting.options.map((option) => option.value).join(", ") : setting.type === "boolean" ? "true, false" : setting.min !== undefined ? `${setting.min} to ${setting.max}` : "Text"}</td>
                    <td className="px-5 py-2.5 text-muted-foreground">{setting.default === undefined || setting.default === "" ? "–" : String(setting.default)}</td></tr>
                ))}</tbody>
              </table></div>
            </Panel>
          )}
          {model.voices && <Panel title="Voices"><ul className="flex flex-wrap gap-1.5">{model.voices.map((voice) => <li key={voice}><Tag className="font-mono">{voice}</Tag></li>)}</ul></Panel>}
        </div>

        <div className="min-w-0 space-y-5">
          {model.prices.length > 0 && (
            <Panel title="API price" className="pb-3">
              <dl className="text-sm tabular-nums">{model.prices.map((price) => (
                <div key={price.label} className="flex items-baseline justify-between gap-4 border-t border-border py-2 first:border-0 first:pt-0"><dt className="text-muted-foreground">{price.label}</dt><dd className="text-right">{rate(price.usd)} <span className="text-xs text-muted-foreground">{unitText(price.unit)}</span></dd></div>
              ))}</dl>
            </Panel>
          )}
          {example && (
            <section ref={creditGuide} id="studio-credits" tabIndex={-1} aria-label="How Studio credits work" className="scroll-mt-24">
              <Panel title="How Studio credits work">
                <div className="space-y-3 text-sm leading-6">
                  <p>Summarizing one page with {model.name} costs about <strong className="font-medium">{creditLabel(example.credits)}</strong> in Studio.</p>
                  <p className="text-muted-foreground">A token is a small piece of text. For a fair comparison, we use one request that reads {example.inputTokens.toLocaleString("en-US")} uncached input tokens and writes a short summary of {example.outputTokens.toLocaleString("en-US")} output tokens.</p>
                  <dl className="text-xs tabular-nums">
                    <div className="flex flex-wrap justify-between gap-x-2 border-t py-2"><dt>1 million input tokens</dt><dd>{creditLabel(example.inputPerMillion)}</dd></div>
                    <div className="flex flex-wrap justify-between gap-x-2 border-y py-2"><dt>1 million output tokens</dt><dd>{creditLabel(example.outputPerMillion)}</dd></div>
                  </dl>
                  <p className="text-muted-foreground">Studio adds the reading and writing costs and rounds up to a whole credit for each paid request. Chat history, tools and longer replies can add to the cost. Reusing cached text can lower it.</p>
                  <p className="text-muted-foreground">Developer API requests use the separate dollar rates on this page.</p>
                </div>
              </Panel>
            </section>
          )}
          <Panel title="Details" className="pb-3">
            <dl className="text-sm [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-4 [&>div]:border-t [&>div]:border-border [&>div]:py-2 [&>div:first-child]:border-0 [&>div:first-child]:pt-0 [&_dt]:shrink-0 [&_dt]:text-muted-foreground">
              {model.kind !== "speech" || !model.voices ? <div><dt>Model ID</dt><dd className="flex min-w-0 items-center gap-1"><code className="truncate text-xs">{model.id}</code><CopyButton value={model.id} label="Copy model ID" /></dd></div> : null}
              {model.contextWindow ? <div><dt>Context</dt><dd>{model.contextWindow.toLocaleString("en-US")} tokens</dd></div> : null}
              <div><dt>Takes</dt><dd><Carries list={model.inputs} /></dd></div>
              <div><dt>Gives</dt><dd><Carries list={model.outputs} /></dd></div>
              {model.maxInputs ? <div><dt>Reference images</dt><dd>Up to {model.maxInputs}</dd></div> : null}
              <div><dt>Endpoint</dt><dd className="min-w-0"><code className="block truncate text-xs">{model.endpoint.path}</code></dd></div>
              <div><dt>Permission</dt><dd><code className="text-xs">{model.endpoint.scope}</code></dd></div>
            </dl>
          </Panel>
          {others.length > 0 && (
            <Panel title={`More ${kind.title.toLowerCase()}`} className="pb-2">
              <ul className="-mx-2">{others.slice(0, 5).map((other) => (
                <li key={other.id}><Link href={link(`/${other.id}`)} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-accent"><MakerIcon maker={other.maker} size={16} /><span className="truncate">{other.name}</span></Link></li>
              ))}</ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function Carries({ list }: { list: string[] }) {
  return <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">{list.map((item) => {
    const [label, Icon] = carries[item as keyof typeof carries] ?? [item, FileText];
    return <span key={item} className="inline-flex items-center gap-1.5"><Icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />{label}</span>;
  })}</span>;
}
