"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, LibraryBig, Monitor, Presentation, Square, Volume2 } from "lucide-react";
import { LibraryPickerDialog, type LibraryPickerItem } from "@/components/sessions/chat/library-picker-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MeetingButton } from "./meeting-controls";
import { Button } from "@/components/ui/button";
import { closeMeetingFrame, meetingFrame, showMeetingFrame } from "@/lib/meeting-frame";
import { presentationPages, type PresentationPage } from "@/lib/tools/presentation-pages";

type Props = {
  agentId?: string;
  initial?: PresentationPage[];
  powerpointId?: string;
  onFrame?: (jpeg: string) => void;
  disabled?: boolean;
};

async function positionedSlides(itemId: string | undefined, fallback: PresentationPage[], signal: AbortSignal) {
  if (!itemId || fallback.some(p => p.image)) return fallback;
  try {
    const { powerpointPages } = await import("@/lib/tools/powerpoint");
    return await powerpointPages(itemId, signal);
  } catch {
    signal.throwIfAborted();
    return fallback;
  }
}

export function PresentationButton({ pages, powerpointId }: { pages: PresentationPage[]; powerpointId?: string }) {
  if (!pages.length && !powerpointId) return null;
  return <Dialog>
    <DialogTrigger asChild>
      <button type="button" aria-label="Present in a meeting" title="Present in a meeting"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-muted/70">
        <Presentation aria-hidden className="size-4" />
      </button>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Present in a meeting</DialogTitle>
        <DialogDescription>Review one frame at a time. Keep this panel open while presenting.</DialogDescription>
      </DialogHeader>
      <MeetingPresenter initial={pages} powerpointId={powerpointId} />
    </DialogContent>
  </Dialog>;
}

export function MeetingPresenter({ agentId, initial, powerpointId, onFrame, disabled }: Props) {
  const [library, setLibrary] = useState(false);
  const [pages, setPages] = useState<PresentationPage[]>([]);
  const [index, setIndex] = useState(0);
  const [frame, setFrame] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [display, setDisplay] = useState(false);
  const [script, setScript] = useState("");
  const [shown, setShown] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const tab = useRef<Window | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const imageURL = useRef("");
  const callback = useRef(onFrame);
  callback.current = onFrame;

  function silence() {
    if (utterance.current) {
      utterance.current.onend = null;
      utterance.current.onerror = null;
      utterance.current = null;
      if (tab.current && !tab.current.closed) {
        try { tab.current.speechSynthesis?.cancel(); } catch { /* Navigation ends playback. */ }
      }
    }
    setSpeaking(false);
  }
  function close() {
    silence();
    closeMeetingFrame(tab.current);
    tab.current = null;
    setDisplay(false);
    setShown("");
  }
  useEffect(() => () => {
    request.current?.abort();
    if (imageURL.current) URL.revokeObjectURL(imageURL.current);
    close();
  }, [agentId]);

  async function preview(load: (signal: AbortSignal) => Promise<PresentationPage[]>, next = 0) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setFrame("");
    setScript("");
    setError("");
    silence();
    callback.current?.("");
    try {
      const result = await load(signal);
      if (signal.aborted) return;
      if (!result[next]) throw new Error("No pages available");
      setPages(result);
      setIndex(next);
      const jpeg = await meetingFrame(result[next], signal);
      if (signal.aborted) return;
      setFrame(jpeg);
      callback.current?.(jpeg.slice(jpeg.indexOf(",") + 1));
    } catch {
      if (!signal.aborted) setError("No preview available. Check the agent’s browser or try a rendered slide, sheet or image under 12 MB.");
    } finally { if (!signal.aborted) setBusy(false); }
  }

  const first = useRef(initial);
  useEffect(() => {
    if (first.current?.length || powerpointId) void preview(signal => positionedSlides(powerpointId, first.current ?? [], signal));
  }, []);

  function fromLibrary([file]: LibraryPickerItem[]) {
    setLibrary(false);
    if (!file) return;
    void preview(async signal => {
      if (file.kind === "image") return [{ title: "Image", image: "/api/library-file/" + encodeURIComponent(file.itemId) }];
      const res = await fetch(`/api/library/${encodeURIComponent(file.itemId)}/preview`, { cache: "no-store", signal });
      if (!res.ok) throw new Error();
      const body = await res.json();
      const pages = presentationPages(body.data ?? body);
      const id = file.kind === "presentation" && /\.pptx$/i.test(file.name) && file.sizeBytes <= 12_000_000 ? file.itemId : undefined;
      return positionedSlides(id, pages, signal);
    });
  }

  function fromComputer() {
    if (!agentId) return;
    void preview(async signal => {
      const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}/computer`, { cache: "no-store", signal });
      if (!res.ok) throw new Error();
      const { data } = await res.json();
      const image = (data?.computer ?? data)?.browser?.screenshot;
      if (typeof image !== "string" || !image) throw new Error();
      return [{ title: "Agent browser snapshot", image }];
    });
  }

  function present() {
    try {
      tab.current = showMeetingFrame(tab.current, frame);
      setDisplay(true);
      setShown(frame);
      setError("");
    } catch { setError("Allow this site to open a presentation tab and try again."); }
  }
  function speak() {
    let engine: SpeechSynthesis | undefined;
    try {
      if (tab.current && !tab.current.closed && tab.current.location.href === "about:blank") engine = tab.current.speechSynthesis;
    } catch { /* This tab has been navigated. */ }
    const voice = engine?.getVoices().find(v => v.localService && v.lang.startsWith(navigator.language.split("-")[0]));
    if (shown !== frame || !engine || !voice || !script.trim()) {
      setError("No matching on-device voice is available. Use these notes as a script.");
      return;
    }
    setError("");
    const part = new SpeechSynthesisUtterance(script.trim());
    part.voice = voice;
    part.onend = part.onerror = () => { utterance.current = null; setSpeaking(false); };
    utterance.current = part;
    setSpeaking(true);
    engine.speak(part);
  }
  const page = pages[index];
  return (
    <div className="min-w-0 space-y-2.5 text-xs">
      {!initial && <div className="flex flex-wrap gap-1.5 [container-type:inline-size]">
        <MeetingButton label="Library" disabled={disabled || busy} onClick={() => setLibrary(true)}><LibraryBig aria-hidden /></MeetingButton>
        <MeetingButton label="Agent browser" disabled={disabled || busy} onClick={fromComputer}><Monitor aria-hidden /></MeetingButton>
        <MeetingButton label="Image" disabled={disabled || busy} onClick={() => upload.current?.click()}><ImagePlus aria-hidden /></MeetingButton>
        <input ref={upload} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          void preview(async () => {
            if (file.size > 12_000_000 || !/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error();
            if (imageURL.current) URL.revokeObjectURL(imageURL.current);
            imageURL.current = URL.createObjectURL(file);
            return [{ title: "Image", image: imageURL.current }];
          });
        }} />
      </div>}
      <LibraryPickerDialog open={library} onOpenChange={setLibrary} attachedFileIds={[]} maxSelection={1}
        allowedKinds={["presentation", "spreadsheet", "image", "pdf"]} onAdd={fromLibrary} />
      {busy && <p role="status">Preparing preview…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!error && !busy && !frame && (
        <p className="text-muted-foreground">Choose a slide, sheet or image, or take a snapshot of the agent’s last browser view. Only the frame you approve will be visible.</p>
      )}
      {frame && <img src={frame} alt="Private presentation preview" className="aspect-video w-full rounded-xl bg-neutral-900 object-contain" />}
      {frame && page?.text && !page.image && <p className="text-muted-foreground">
        {page.draw ? "PowerPoint preview. Check alignment before sharing." : "Text preview. Layout and pictures may differ from the original."}
      </p>}
      {page && pages.length > 1 && (
        <div className="flex items-center justify-between gap-2">
          <Button type="button" aria-label="Previous preview" size="icon" variant="outline" disabled={disabled || busy || index === 0}
            onClick={() => void preview(async () => pages, index - 1)}><ChevronLeft /></Button>
          <span className="min-w-0 truncate">{page.title} · {index + 1} / {pages.length}</span>
          <Button type="button" aria-label="Next preview" size="icon" variant="outline" disabled={disabled || busy || index + 1 >= pages.length}
            onClick={() => void preview(async () => pages, index + 1)}><ChevronRight /></Button>
        </div>
      )}
      {!onFrame && (frame || display) && (
        <>
          <div className="flex flex-wrap gap-2 [container-type:inline-size]">
            <MeetingButton label={display ? "Show this frame" : "Open presentation tab"} variant="default" disabled={!frame} onClick={present}><Presentation aria-hidden /></MeetingButton>
            {display && <MeetingButton label="End presentation" onClick={close}><Square aria-hidden /></MeetingButton>}
          </div>
          {display && frame !== shown && <p role="status" className="font-medium">Preview changed. The audience still sees your last frame.</p>}
          <p className="text-muted-foreground">Share only the “Agent Commons · Presentation” tab in your call. Changing the preview leaves the last frame on screen until you show a new one.</p>
          {display && frame && shown === frame && <details>
            <summary className="cursor-pointer py-1 font-medium">Speaker notes</summary>
            {page?.text && <button type="button" disabled={speaking} className="my-1 block underline" onClick={() => setScript(page.text!.slice(0, 900))}>Use extracted slide text</button>}
            <textarea aria-label="Speaker notes" className="mt-2 min-h-20 w-full rounded-lg border bg-transparent p-2"
              maxLength={1000} value={script} onChange={e => setScript(e.target.value)} placeholder="What should the audience hear?" />
            <p className="my-1 text-muted-foreground">The notes stay off screen. Tell listeners this is an AI voice. Check whether your meeting app shares device speech.</p>
            <Button type="button" variant="outline" size="sm" disabled={!speaking && !script.trim()} onClick={speaking ? silence : speak}>
              <Volume2 />{speaking ? "Stop voice" : "Read aloud on device"}
            </Button>
          </details>}
        </>
      )}
    </div>
  );
}
