"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const NONE = "__none";
/** A small select that reads as its value. An empty id means no filter. */
export function Pick<T extends string>({ label, value, options, onChange, className, id, disabled }: {
  label: string; value: T; options: readonly { id: T; label: string; note?: string }[]; onChange: (value: T) => void; className?: string; id?: string; disabled?: boolean;
}) {
  return (
    <Select value={value || NONE} disabled={disabled} onValueChange={(next) => onChange((next === NONE ? "" : next) as T)}>
      <SelectTrigger id={id} aria-label={label} className={cn("h-9 w-auto gap-2 rounded-lg bg-white text-sm shadow-none", className)}><SelectValue /></SelectTrigger>
      <SelectContent className="max-h-80 rounded-lg">{options.map((option) => <SelectItem key={option.id || NONE} value={option.id || NONE} className="rounded-md">{option.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
