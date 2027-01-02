"use client";
import { useState } from "react";
import {
  Box,
  CircuitBoard,
  DraftingCompass,
  Loader2,
  PenLine,
  Table2,
  Workflow,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { starter, starts, type Start } from "@/lib/design-starters";
import { saveDesign } from "@/lib/designs";

const icons = {
  model: Box,
  rover: Box,
  circuit: CircuitBoard,
  blink: CircuitBoard,
  cad: DraftingCompass,
  plate: DraftingCompass,
  sketch: PenLine,
  erd: Table2,
  flow: Workflow,
};
export default function NewDesign({ close }: { close: () => void }) {
  const [kind, choose] = useState<Start>("sketch");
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
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New design</DialogTitle>
          <DialogDescription>
            Start on a blank canvas or explore an editable example.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(Object.keys(starts) as Start[]).map((key) => {
            const Icon = icons[key];
            return (
              <button
                key={key}
                aria-pressed={kind === key}
                onClick={() => choose(key)}
                className="flex flex-col gap-1.5 rounded-xl border border-stone-200 p-3 text-left text-sm font-medium hover:bg-muted aria-pressed:border-foreground aria-pressed:bg-muted"
              >
                <Icon size={18} />
                {starts[key][0]}
                <span className="text-xs font-normal text-stone-500">
                  {starts[key][1]}
                </span>
              </button>
            );
          })}
        </div>
        <form
          className="flex gap-2"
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
            aria-label="Design name"
            placeholder={starts[kind][0]}
            value={name}
            onChange={(e) => rename(e.target.value)}
            maxLength={50}
          />
          <Button type="submit" disabled={saving}>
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
