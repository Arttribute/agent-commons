// Manifest hashes checked against the official Ollama registry. Current and
// legacy default releases stay reviewed; user-selected models remain
// available without being silently substituted for a default.
const REVIEWED_DEFAULT_DIGESTS = new Map<string, readonly string[]>([
  ["qwen3.5:2b-q4_K_M", ["1e2d21a4f03ab9e4a9c1976a4b7e88f21de61d65f2c5485d8fde8942be73f1e7"]],
  ["qwen3.5:2b", [
    "324d162be6ca5629ae4517c8710434d0bd2d665bc94dbad46e9af8fbf8a2f0df",
    "0689d44085e06d165161a8a9a1731344278cfb5aade63a3c3dbdb48ab54b130a",
  ]],
  ["qwen3:1.7b", ["8f68893c685c3ddff2aa3fffce2aa60a30bb2da65ca488b61fff134a4d1730e7"]],
]);

export function assertReviewedModelDigest(model: string, digest: string | undefined) {
  const expected = REVIEWED_DEFAULT_DIGESTS.get(model);
  if (expected && (!digest || !expected.includes(digest))) {
    throw new Error(`The installed ${model} differs from the reviewed default. Choose another installed model in General settings or update Agent Commons for a newer reviewed release.`);
  }
}
