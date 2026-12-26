import { SpeechTurns, type VoiceTurn } from "./voice-input";
import { matchSpokenTarget, previewSpokenTarget } from "./realtime";

function setup() {
  const results: VoiceTurn[] = [],
    discarded: number[] = [],
    began: number[] = [];
  const turns = new SpeechTurns({
    onTurn: (x) => results.push(x),
    onStart: (id) => began.push(id),
    onDiscard: (id) => discarded.push(id),
  });
  function frames(n: number, v = 0.001) {
    for (let i = 0; i < n; i++) turns.push(new Float32Array(480).fill(v));
  }
  return { turns, results, began, discarded, frames };
}
test("pre-roll, short pauses, final tail, stable turn IDs and WAV header", async () => {
  const { turns, frames, results, began } = setup();
  turns.connected(true);
  frames(50);
  frames(10, 0.1);
  turns.words("Save");
  frames(21);
  frames(15, 0.09);
  turns.words(" changes");
  frames(60);
  frames(18, 0.2);
  turns.words("Cancel");
  turns.finish();
  expect(began).toEqual([1, 2]);
  expect(results.map((r) => r.caption)).toEqual(["Save changes", "Cancel"]);
  const data = new DataView(await results[0].audio.arrayBuffer());
  expect(new TextDecoder().decode(data.buffer.slice(0, 4))).toBe("RIFF");
  expect(data.getUint32(24, true)).toBe(24000);
  expect(data.byteLength).toBe(results[0].durationMs * 48 + 44);
  expect(results[0].durationMs).toBe((12 + 10 + 21 + 15 + 9) * 20);
});
test("skip background clicks, discard interrupted speech and reject stale captions", () => {
  const { turns, results, frames, discarded } = setup();
  frames(2, 0.09);
  frames(60);
  frames(5, 0.09);
  frames(60);
  turns.connected(true);
  frames(16, 0.09);
  turns.words("old");
  turns.finish(true);
  frames(16, 0.09);
  turns.words("partial");
  turns.connected(false);
  frames(60);
  expect(discarded).toEqual([1, 2]);
  expect(results).toHaveLength(1);
  expect(results[0].caption).toBeUndefined();
});
test("bound long turns and captions that lag behind speech", () => {
  const { turns, results, frames } = setup();
  turns.connected(true);
  frames(10, 0.09);
  turns.words("start");
  frames(1500, 0.09);
  expect(results[0].durationMs).toBe(30000);
  expect(results[0].caption).toBeUndefined();
});
const choices = [
  { id: "secret-12", label: "Save changes", role: "button" },
  { id: "secret-2", label: "Cancel", pointed: true },
];
test("preview by name, point or abstain", () => {
  expect(previewSpokenTarget("the save changes button", choices)).toBe(
    choices[0]
  );
  expect(previewSpokenTarget("move this", choices)).toBe(choices[1]);
  expect(
    previewSpokenTarget("Save changes", choices.concat(choices))
  ).toBeUndefined();
  expect(
    previewSpokenTarget("Save changes or cancel", choices)
  ).toBeUndefined();
});
test("ground against real choices only and abstain on weak, missing or conflicting votes", async () => {
  for (const [a, b, ok] of [
    [0.97, 0.05, true],
    [0.78, 0.2, false],
    [1, 0.92, false],
    [1, NaN, false],
  ] as const) {
    const result = await matchSpokenTarget(
      "Keep my edits",
      choices,
      async (body) => {
        expect(body.input).not.toContain("secret");
        const parsed = JSON.parse(body.input);
        const probabilities = Object.fromEntries(
          parsed.choices.map((c: any, i: number) => [
            "target_" + i,
            c.label === "Cancel" ? b : a,
          ])
        );
        return { data: { probabilities } };
      }
    );
    expect(result).toBe(ok ? choices[0] : null);
  }
});
