import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/*.test.ts'],
  outDir: '.test',
  outExtension: () => ({ js: '.cjs' }),
  format: ['cjs'],
  target: 'node18',
  noExternal: [/.*/],
  splitting: false,
  // node:test has no name without the prefix.
  removeNodeProtocol: false,
  clean: true,
  define: { __CLI_VERSION__: '"test"' },
});
