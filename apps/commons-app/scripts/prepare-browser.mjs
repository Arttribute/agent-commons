import "./copy-pdfjs.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

execFileSync(process.execPath, ["scripts/build-code-lab.mjs"], {
  cwd: fileURLToPath(new URL("../../commons-courses/", import.meta.url)),
  env: {
    ...process.env,
    COMMONLAB_RUNTIME_OUT: fileURLToPath(
      new URL("../public/code-runtime/", import.meta.url),
    ),
  },
  stdio: "inherit",
});
