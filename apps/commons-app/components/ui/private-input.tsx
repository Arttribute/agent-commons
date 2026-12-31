"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type ComponentProps } from "react";
import { reconcileSecret, replaceSecret } from "@/lib/tools/private-field";
import { Input } from "./input";

type Props = Omit<ComponentProps<"input">, "onChange" | "value" | "type" | "ref" | "name" | "defaultValue"> & {
  value?: string;
  onPrivateChange: (value: string) => void;
};
export type PrivateHandle = { readonly value: string; clear: () => void };

// These are one-use inputs, not sign-in credentials. Chrome can offer to
// persist an ordinary password field even when the owner declines a review.
// Intercept typing and paste before insertion, render bullets only, and never
// put the raw value in a form field, attribute, URL or browser storage.
export const PrivateInput = forwardRef<PrivateHandle, Props>(function PrivateInput(
  { onPrivateChange, value, maxLength = 4096, ...props }, ref,
) {
  const raw = useRef("");
  const field = useRef<HTMLInputElement>(null);
  const [mask, setMask] = useState("");
  const current = () => value ?? raw.current;
  function write(next: ReturnType<typeof replaceSecret>) {
    const element = field.current;
    // Invalid replacement must invalidate an earlier ready value and consent.
    if (!next) next = { value: "", caret: 0 };
    if (value === undefined) raw.current = next.value;
    const hidden = "•".repeat(next.value.length);
    if (element) {
      element.value = hidden;
      element.setSelectionRange(next.caret, next.caret);
    }
    setMask(hidden);
    onPrivateChange(next.value);
  }
  function insert(text: string) {
    const input = field.current;
    if (input) write(replaceSecret(current(), input.selectionStart ?? 0, input.selectionEnd ?? 0, text, maxLength));
  }
  useImperativeHandle(ref, () => ({
    get value() { return current(); },
    clear() { write({ value: "", caret: 0 }); },
  }));
  return <Input {...props} ref={field} type="text" inputMode="text" autoComplete="off"
    spellCheck={false} autoCorrect="off" autoCapitalize="off" data-1p-ignore data-lpignore="true"
    maxLength={maxLength} value={value === undefined ? mask : "•".repeat(value.length)}
    onPaste={e => { e.preventDefault(); insert(e.clipboardData.getData("text/plain").trim()); }}
    onDrop={e => e.preventDefault()} onCopy={e => e.preventDefault()} onCut={e => e.preventDefault()}
    onBeforeInput={e => {
      const data = (e.nativeEvent as InputEvent).data;
      if (typeof data === "string" && data && e.cancelable) { e.preventDefault(); insert(data); }
    }}
    onChange={e => {
      const el = e.currentTarget;
      write(reconcileSecret(current(), el.value, el.selectionStart ?? el.value.length, maxLength));
    }}
  />;
});
