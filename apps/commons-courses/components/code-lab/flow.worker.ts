import { volumeFlow } from "./tunnel-grid";
let flow: ReturnType<typeof volumeFlow> | undefined;
// Compute only when the previous snapshot has reached the view.
// Pausing or hiding the tab stops requests, so no worker queue can build up.
self.onmessage = ({
  data,
}: {
  data: { mask: Uint8Array; inlet: number } | null;
}) => {
  try {
    if (data) flow = volumeFlow(data.mask, data.inlet);
    if (!flow) return;
    const start = performance.now();
    let steps = 0;
    do {
      flow.advance();
      steps++;
    } while (steps < 16 && performance.now() - start < 75);
    const result = flow.snapshot();
    self.postMessage(result, { transfer: [result.field.buffer] });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
