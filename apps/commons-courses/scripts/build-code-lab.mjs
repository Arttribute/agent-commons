import { browserTypeScript } from "./browser-typescript.mjs";
import { build } from "esbuild";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);
const outdir = process.env.COMMONLAB_RUNTIME_OUT || "public/code-runtime";
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: ["lib/code-lab/uno.worker.ts", "lib/code-lab/sandbox.worker.ts"],
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  outdir,
});
const mp = dirname(
  require.resolve("@micropython/micropython-webassembly-pyscript"),
);
for (const file of [
  "micropython.mjs",
  "micropython.wasm",
  "micropython-ulab.wasm",
]) {
  await copyFile(mp + "/" + file, outdir + "/" + file);
}
// Lazy-loaded only for TypeScript programs in the opaque browser sandbox.
await writeFile(
  outdir + "/typescript.js",
  await browserTypeScript(require.resolve("typescript")),
);
for (const [src, dest] of [
  ["LICENSE.txt", "typescript-license.txt"],
  ["ThirdPartyNoticeText.txt", "typescript-third-party.txt"],
]) {
  await copyFile("node_modules/typescript/" + src, outdir + "/" + dest);
}
const license = await readFile("node_modules/avr8js/LICENSE", "utf8");
await writeFile(
  outdir + "/licenses.txt",
  "TypeScript · https://github.com/microsoft/TypeScript · typescript-license.txt · typescript-third-party.txt\nAVR8js · https://github.com/wokwi/avr8js\nMicroPython · https://github.com/micropython/micropython\nulab · https://github.com/v923z/micropython-ulab\n" +
    license.replace(
      "Copyright (c) 2019-2025 Uri Shaked",
      "Copyright (c) 2019-2025 Uri Shaked (AVR8js)\nCopyright (c) 2013-2026 Damien P. George (MicroPython)\nCopyright (c) 2019 Zoltán Vörös (ulab)",
    ) +
    "\nThe Uno compiler loads separately from npm. Toolchain sources and notices\nhttps://github.com/horang-corp/avr-gcc-wasm\nhttps://github.com/horang-corp/avr-gcc-wasm/blob/main/THIRD_PARTY_NOTICES.md\n",
);
