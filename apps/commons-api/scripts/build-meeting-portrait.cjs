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
        export { faceUrl, readLook, defaultLook, avatarView, avatarSide, motionLook } from '../commons-app/lib/agent-look';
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
  // Ship the hands-free renderer as a single offline document. Only this
  // exact script is allowed to run. The camera never needs a session cookie.
  const js = buildSync({
    absWorkingDir: root, entryPoints: ['scripts/meeting-camera.mjs'],
    platform: 'browser', bundle: true, format: 'iife', minify: true, write: false,
    alias: { '@agent-commons/agent-core/avatar': require.resolve('@agent-commons/agent-core/avatar') },
  }).outputFiles[0].text;
  if (/<\/script/i.test(js)) throw new Error('Unexpected script closing tag');
  const digest = require('node:crypto').createHash('sha256').update(js).digest('base64');
  const policy = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${digest}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-scripts`;
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="referrer" content="no-referrer"><title>Agent Commons AI</title>
<style>
body{margin:0;overflow:hidden;background:#1b1a19;color:#fafaf9;font:500 min(5vh,5vw) system-ui,sans-serif}
canvas{display:block;position:absolute;left:50%;top:43.5%;transform:translate(-50%,-50%);width:min(62.2vh,92vw);aspect-ratio:1;height:min(62.2vh,92vw)}
footer{position:absolute;top:81%;left:3%;right:3%;display:flex;justify-content:center;align-items:center;gap:.5em;white-space:nowrap}
bdi{overflow:hidden;text-overflow:ellipsis;font-weight:600}
i{flex:none;width:.5em;height:.5em;border-radius:50%}span{opacity:.8}
bdi:empty,bdi:empty+i{display:none}
</style><body><canvas></canvas><footer><bdi></bdi><i></i><span>Agent Commons AI</span></footer><script>${js}</script></body></html>`;
  require('node:fs').writeFileSync(resolve(root, 'dist/meeting-camera.json'), JSON.stringify({ html, policy }));
  buildSync({
    absWorkingDir: root, entryPoints: ['scripts/meeting-document.mjs'],
    platform: 'browser', bundle: true, format: 'iife', minify: true,
    alias: { fflate: require.resolve('fflate') },
    outfile: resolve(root, 'dist/meeting-document.js'),
  });
  return outfile;
}

if (require.main === module) buildPortrait();
module.exports = buildPortrait;
