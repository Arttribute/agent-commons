// Compile the same drawing and saved-look parser Studio runs. Keep the canvas
// shims local to this bundle. No DOM or browser globals are installed in Nest.
const { buildSync } = require('esbuild');
const { resolve } = require('node:path');

function buildPortrait() {
  const root = resolve(__dirname, '..');
  const outfile = resolve(root, 'dist/meeting-portrait.cjs');
  buildSync({
    absWorkingDir: root,
    stdin: {
      resolveDir: root,
      contents: `
        export { Agent } from '../commons-app/lib/commons-motion/agent';
        export { readLook, defaultLook, avatarView, avatarSide, motionLook } from '../commons-app/lib/agent-look';
      `,
    },
    platform: 'node',
    bundle: true,
    format: 'cjs',
    alias: { '@agent-commons/agent-core/avatar': require.resolve('@agent-commons/agent-core/avatar') },
    banner: {
      js: `const window = { devicePixelRatio: 1 };
        const ResizeObserver = class { observe() {} disconnect() {} };
        const document = { createElement: () => require('@napi-rs/canvas').createCanvas(1, 1) };`,
    },
    outfile,
  });
  return outfile;
}

if (require.main === module) buildPortrait();
module.exports = buildPortrait;
