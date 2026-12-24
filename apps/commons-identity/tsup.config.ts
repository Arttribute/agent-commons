import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", "register-link-client": "scripts/register-link-client.ts" },
  format: ["esm"],
  target: "node22",
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
  noExternal: ["@better-auth/oauth-provider"],
});
