import { formatCode } from "./format-code";

// No source is sent to a remote formatter. Invalid or incomplete snippets
// remain available as wrapped text.
self.onmessage = async ({ data }: MessageEvent<{ id: number; code: string; language: string }>) => {
  const { id, code, language } = data;
  const display = await formatCode(code, language).catch(() => null);
  self.postMessage({ id, display });
};
