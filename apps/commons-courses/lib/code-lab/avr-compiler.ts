// Fetch the published AVR GCC toolchain once, without sending the sketch off-device.
// Its pinned npm tarball avoids 600+ requests for individual headers and object files.
const registry =
  "https://registry.npmjs.org/@horang-corp/avr-gcc-wasm/-/avr-gcc-wasm-0.2.0.tgz";
const integrity =
  "sha512-N7evT4c8E/9sIKVk0VbC8V+i9UTubHgY5Frxh6LB+OR8BytXmU1cE20poIY0ndj7FwqUPzy1SQfBOAWUDNyU4A==";

const decoder = new TextDecoder();
function moduleUrl(text: string) {
  return URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
}

async function loadCompiler() {
  const response = await fetch(registry, {
    integrity,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "force-cache",
  });
  if (!response.ok || !response.body)
    throw new Error(
      "Could not download the Uno compiler. Check your connection and retry.",
    );
  const tar = new Uint8Array(
    await new Response(
      response.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  // The integrity-checked package uses only short, regular ustar entries.
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  for (let offset = 0; offset + 512 <= tar.length && tar[offset];) {
    const name = decoder
      .decode(tar.subarray(offset, offset + 100))
      .split("\0")[0];
    const size = parseInt(
      decoder.decode(tar.subarray(offset + 124, offset + 136)),
      8,
    );
    offset += 512;
    files.set(name, tar.subarray(offset, offset + size));
    offset += Math.ceil(size / 512) * 512;
  }
  const get = (path: string) => {
    const bytes = files.get("package/" + path);
    if (!bytes) throw new Error("Missing compiler asset " + path);
    return bytes;
  };
  const source = decoder
    .decode(get("firmware-builder.js"))
    .replace(/"\.\/(tools\/[\w-]+\.mjs)"/g, (_, path) =>
      JSON.stringify(moduleUrl(decoder.decode(get(path)))),
    )
    .replace(
      'new URL("./", import.meta.url)',
      'new URL("https://toolchain.invalid/")',
    );
  // Resolve the upstream loader's fetch calls from memory in this dedicated worker.
  globalThis.fetch = async (input) => {
    const path = new URL(String(input)).pathname.slice(1);
    return new Response(get(path), {
      headers: {
        "Content-Type": path.endsWith(".wasm")
          ? "application/wasm"
          : "application/octet-stream",
      },
    });
  };
  return (await import(moduleUrl(source))).buildFirmware as (o: {
    source: string;
  }) => Promise<{ hex: string; fitsTarget: boolean; flashBytes: number }>;
}

export async function compile(code: string) {
  let build;
  try {
    build = await loadCompiler();
  } catch (e) {
    throw new Error(
      "Unable to load AVR GCC from npm. Check your connection and try again. " +
        String(e),
    );
  }
  const result = await build({
    source: '#include <Arduino.h>\n#line 1 "sketch.ino"\n' + code,
  });
  if (!result.fitsTarget)
    throw new Error("The sketch exceeds the Uno flash budget of 32,256 bytes.");
  const words = new Uint16Array(16384);
  const bytes = new Uint8Array(words.buffer);
  for (const line of result.hex.trim().split(/\r?\n/)) {
    if (line.slice(7, 9) !== "00") continue;
    const base = parseInt(line.slice(3, 7), 16);
    for (let i = 0; i < parseInt(line.slice(1, 3), 16); i++)
      bytes[base + i] = parseInt(line.slice(9 + 2 * i, 11 + 2 * i), 16);
  }
  return { words, flashBytes: result.flashBytes };
}
