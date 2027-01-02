"use client";
import { useState } from "react";
import {
  Box,
  CircuitBoard,
  DraftingCompass,
  Loader2,
  PenLine,
  Check,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { starter, starts, type Start } from "@/lib/design-starters";
import { saveDesign } from "@/lib/designs";

const types = [
  {
    key: "sketch",
    icon: PenLine,
    blank: "Blank board",
    examples: ["flow", "erd"],
  },
  {
    key: "model",
    icon: Box,
    blank: "Empty workplane",
    examples: [
      "stride",
      "kestrel",
      "swift",
      "ember",
      "vento",
      "rover",
      "servoBench",
    ],
  },
  {
    key: "circuit",
    icon: CircuitBoard,
    blank: "Empty circuit",
    examples: ["blink", "striker"],
  },
  {
    key: "cad",
    icon: DraftingCompass,
    blank: "Blank drawing",
    examples: ["plate"],
  },
] as const;
export default function NewDesign({ close }: { close: () => void }) {
  const [kind, choose] = useState<Start>("sketch");
  const selected =
    types.find(
      ({ key, examples }) =>
        key === kind || examples.some((example) => example === kind),
    ) ?? types[0];
  const [name, rename] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <DialogContent
        tabIndex={-1}
        overlayClassName="bg-black/40"
        className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl p-5 sm:rounded-2xl sm:p-6 outline-none"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.target as HTMLElement).focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>New design</DialogTitle>
          <DialogDescription className="sr-only">
            Choose a design type, then start from scratch or use a template.
          </DialogDescription>
        </DialogHeader>
        <div
          className="grid grid-cols-2 gap-2"
          role="group"
          aria-label="Design type"
        >
          {types.map(({ key, icon: Icon }) => (
            <button
              type="button"
              key={key}
              aria-pressed={selected.key === key}
              disabled={saving}
              onClick={() => {
                if (key !== selected.key) choose(key);
                setError("");
              }}
              className="relative flex items-center gap-2 rounded-xl border border-stone-200 px-3 py-4 text-left text-sm font-medium transition-colors hover:bg-muted aria-pressed:border-foreground aria-pressed:bg-muted focus-visible:outline-offset-2"
            >
              <Icon size={17} className="shrink-0" />
              {starts[key][0]}
              {selected.key === key && (
                <Check size={15} className="ml-auto hidden sm:block" />
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="shrink-0 text-stone-600" id="start-label">
            Start with
          </span>
          <Select
            value={kind}
            disabled={saving}
            onValueChange={(v) => {
              choose(v as Start);
              setError("");
            }}
          >
            <SelectTrigger
              className="min-w-0 rounded-lg"
              aria-labelledby="start-label"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={selected.key}>{selected.blank}</SelectItem>
              {selected.examples.map((key) => (
                <SelectItem key={key} value={key}>
                  {key === "erd" ? "ER diagram" : starts[key][0]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <form
          className="flex min-w-0 gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (saving) return;
            setSaving(true);
            setError("");
            try {
              const fileId = await saveDesign(await starter(kind, name));
              router.push("/library/" + fileId);
              close();
            } catch (e) {
              setError(
                e instanceof Error
                  ? e.message
                  : "Try creating the design again.",
              );
              setSaving(false);
            }
          }}
        >
          <Input
            className="min-w-0 rounded-lg"
            disabled={saving}
            aria-label="Design name"
            placeholder="Name (optional)"
            value={name}
            onChange={(e) => rename(e.target.value)}
            maxLength={50}
          />
          <Button className="rounded-lg" type="submit" disabled={saving}>
            {saving && <Loader2 size={14} className="animate-spin" />}Create
          </Button>
        </form>
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
