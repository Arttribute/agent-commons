"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { defaultLook, faceUrl, portrait, readLook } from "@/lib/agent-look";
import { AgentAvatar } from "./agent-avatar";
import { CharacterCanvas } from "./character";
import { Choices, LookControls } from "./look-controls";

// Use a single frame for animated files and never persist a temporary blob URL.
async function stillImage(file: File) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG, WebP or GIF under 10 MB.");
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error("Could not open this image. Choose another file."); });
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(448, side);
    canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    image.close();
  }
}

async function upload(image: string) {
  const body = new FormData();
  body.append("file", await (await fetch(image)).blob(), "portrait.png");
  const response = await fetch("/api/agents/portrait", { method: "POST", body });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.data?.url) throw new Error(data?.message || data?.error || "Image upload failed. Try again.");
  return data.data.url as string;
}

export default function AgentAvatarUploader({ agentId, name, avatarUrl, size = 88, disabled, onApply, save = false }: {
  agentId?: string;
  name: string;
  avatarUrl?: string | null;
  size?: number;
  disabled?: boolean;
  save?: boolean;
  onApply: (avatar: string, name: string) => void | Promise<void>;
}) {
  const { mode } = useWorkspaceMode();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = () => readLook(avatarUrl) ?? defaultLook(agentId || name || "agent");
  const [look, setLook] = useState(current);
  const [photo, setPhoto] = useState(portrait(avatarUrl));
  const [draft, setDraft] = useState(name);
  const [view, setView] = useState<"face" | "body">("face");

  const toggle = (show: boolean) => {
    if (busy) return;
    if (show) {
      const initial = current();
      setLook(initial);
      setView(initial.preset === "suit" ? "body" : "face");
      setPhoto(portrait(avatarUrl));
      setDraft(name);
      setError("");
    }
    setOpen(show);
  };

  async function choose(file: File) {
    setBusy(true);
    setError("");
    try { setPhoto(await stillImage(file)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not read the file."); }
    finally { setBusy(false); }
  }

  async function apply() {
    setBusy(true);
    setError("");
    try {
      const image = photo && photo !== avatarUrl && mode !== "private-local" ? await upload(photo) : photo;
      await onApply(image ?? faceUrl(look), draft.trim());
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this look. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const avatar = <AgentAvatar agentId={agentId} name={name} src={avatarUrl} size={size} />;
  if (disabled) return avatar;
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <button type="button" className="group relative inline-flex shrink-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Customize agent" title="Customize agent">
          {avatar}
          <span className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full border border-border bg-background shadow-card transition-colors group-hover:bg-muted">
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent overlayClassName="z-[85]" className="z-[86] flex max-h-[92dvh] w-[calc(100%-2rem)] max-w-[32rem] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:rounded-3xl" onOpenAutoFocus={(event) => event.preventDefault()}>
        <div className="relative flex shrink-0 flex-col items-center gap-2 border-b border-border px-5 pb-4 pt-3"
          style={{ background: photo ? undefined : `radial-gradient(ellipse at top, ${look.accent}18, transparent 75%)` }}>
          <DialogTitle className="sr-only">Customize agent</DialogTitle>
          <DialogDescription className="sr-only">Choose a character and color or upload a static image.</DialogDescription>
          <div className="flex h-[clamp(72px,17dvh,150px)] w-48 items-center justify-center">
            {photo ? <AgentAvatar src={photo} name={draft} size={80} /> : <CharacterCanvas look={look} view={view} interactive />}
          </div>
          <Input aria-label="Agent name" value={draft} disabled={busy} placeholder="Agent name" maxLength={128} onChange={(event) => setDraft(event.target.value)}
            className="h-9 w-full max-w-xs rounded-lg border-transparent bg-transparent text-center text-lg font-medium shadow-none hover:border-border focus-visible:bg-background md:text-lg" />
          {!photo && <Choices label="Preview" value={view} options={["face", "body"] as const} onChange={setView} />}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-3">
          {photo ? (
            <div className="space-y-3 py-4 text-center">
              <p className="text-sm text-muted-foreground">This image stays still, even in live calls.</p>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setPhoto(undefined)}>Use an animated face</Button>
            </div>
          ) : <LookControls look={look} onChange={(next) => {
            if (next.preset === "suit" && look.preset !== "suit") setView("body");
            setLook(next);
          }} />}
        </div>
        {error && <p role="alert" className="px-5 py-2 text-sm text-destructive">{error}</p>}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-4 py-3">
          <input ref={input} type="file" className="hidden" accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void choose(file); }} />
          <Button type="button" variant="ghost" disabled={busy} onClick={() => input.current?.click()} className="gap-1.5 rounded-lg px-2 text-xs sm:text-sm">
            <ImagePlus className="h-4 w-4" />{photo ? "Change image" : "Upload image"}
          </Button>
          <Button type="button" className="rounded-full px-5" disabled={busy || (save && !draft.trim())} onClick={apply}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{save ? "Save changes" : "Apply"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
