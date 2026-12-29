// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/build-renderer.mjs: the text it rewrites for the pages, and the
// whole build run as a command against stubs of Vite and esbuild's bundler
// (the real build is the bundle's own job): its steps, what it writes, and the
// check of the editor's chunks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'build-renderer.mjs');
const ADDONS = fs
  .readdirSync(path.join(ROOT, 'src', 'renderer', 'editor', 'addons'))
  .filter((f) => f.endsWith('.ts'))
  .map((f) => f.replace(/\.ts$/, ''));

const ESBUILD = `
import { createRequire } from 'node:module';
const real = createRequire(import.meta.url)(${JSON.stringify(require.resolve('esbuild'))});
export const transformSync = real.transformSync;
export async function build(options) {
  process.stdout.write('ESBUILD ' + JSON.stringify(options.entryPoints) + ' ' + options.format + ' ' + options.outdir + '\\n');
  for (const plugin of options.plugins || []) plugin.setup({ onResolve: (_filter, answer) => { process.stdout.write('THEME ' + answer() + '\\n'); }, resolve: (name) => name });
  if (options.write === false) return { metafile: { inputs: {}, outputs: {} }, outputFiles: process.env.NO_DEVICE_SCRIPT ? [] : [{ text: 'draw("</script>")' }] };
  return { metafile: { inputs: {}, outputs: { 'out/renderer/theme-boot.js': {} } } };
}
`;
const VITE = `
export async function build(config) {
  process.stdout.write('VITE ' + config.configFile.split('/').pop() + ' ' + config.logLevel + '\\n');
  if (process.env.VITE_FAIL) throw new Error(process.env.VITE_FAIL);
}
`;

/** A metafile of the renderer build with each add-on in a chunk of its own, except `left`. */
const metafile = (left = []) => ({
  inputs: {},
  outputs: Object.fromEntries(ADDONS.filter((name) => !left.includes(name)).map((name) => [`out/renderer/chunks/${name}-x.js`, { inputs: { [`src/renderer/editor/addons/${name}.ts`]: {} } }])),
});

/** The preload: the metafile of Vite and the folder of pages are made up (neither exists without a build). */
const preload = (meta) => `
const fs = require('node:fs');
const read = fs.readFileSync;
const readdir = fs.readdirSync;
fs.readFileSync = (file, ...rest) => (String(file).endsWith('renderer.json') ? ${JSON.stringify(JSON.stringify(meta))} : read.call(fs, file, ...rest));
fs.readdirSync = (dir, ...rest) => (String(dir).endsWith('out/renderer') ? ['index.html', 'git.html', 'islands-index.js'] : readdir.call(fs, dir, ...rest));
require('node:module').syncBuiltinESMExports();
`;

const run = (meta, env = {}) => runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD, vite: VITE }, preload: preload(meta), env });

test('the build runs Vite, then the theme boot script and the classic copy, and says what it made', () => {
  const result = run(metafile());
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split('\n');
  assert.equal(lines[0], 'VITE vite.config.mts warn');
  assert.equal(lines[1], 'ESBUILD {"theme-boot":"src/renderer/theme/boot.ts"} iife out/renderer');
  assert.equal(lines[2], 'ESBUILD ["src/renderer/genui/device-page.tsx"] iife out/renderer');
  assert.equal(lines[3], 'THEME @openuidev/react-components/theme');
  assert.equal(lines[4], 'renderer: 2 pages (index.html, git.html) and 1 classic script built apart in out/renderer');
  const written = result.writes.map((w) => path.relative(ROOT, w.file));
  assert.deepEqual(written, [path.join('build', 'licenses', 'meta', 'theme-boot.json'), path.join('out', 'renderer', 'genui-device.html'), path.join('build', 'licenses', 'meta', 'genui-device.json'), path.join('out', 'renderer', 'project-icon.js'), path.join('build', 'licenses', 'meta', 'renderer-common.json')]);
  // The page of a paired device: everything inside, nothing from outside, and a script that cannot end its own tag.
  const page = result.writes[1].text;
  assert.ok(page.includes("default-src 'none'"));
  assert.ok(page.includes('<script>draw("<\\/script>")</script></body></html>'), page.slice(-200));
  const common = JSON.parse(result.writes[4].text);
  assert.deepEqual(Object.keys(common.outputs), ['out/renderer/project-icon.js']);
  assert.equal(common.outputs['out/renderer/project-icon.js'].bytes, result.writes[3].bytes);
  assert.deepEqual(Object.keys(common.outputs['out/renderer/project-icon.js'].inputs), ['src/common/project-icon.ts']);
  // The copy is the module as a classic script: its types are stripped and its links into node_modules go up one folder more.
  const copy = result.writes[3].utf8;
  assert.equal(
    /:\s*(string|number|boolean)\b/.test(
      copy
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n'),
    ),
    false,
  );
  assert.equal(copy.includes('(../node_modules/'), false);
  assert.equal(copy.includes('export type'), false);
});

test('a page of a paired device that comes out without a script is still a page', () => {
  const result = run(metafile(), { NO_DEVICE_SCRIPT: '1' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.writes[1].text.includes('<script></script></body></html>'));
});

test('a Vite build that fails, or an add-on that is in no chunk, stops the build with the reason', () => {
  const failed = run(metafile(), { VITE_FAIL: 'rollup could not resolve ./x' });
  assert.equal(failed.status, 1);
  assert.equal(failed.stderr, 'rollup could not resolve ./x\n');
  assert.equal(failed.stdout.includes('ESBUILD'), false);
  const left = ADDONS[0];
  const wrong = run(metafile([left]));
  assert.equal(wrong.status, 1);
  assert.ok(wrong.stderr.startsWith(`The renderer build's editor chunks are wrong:\nthe editor's ${left} add-on is in no chunk\n`));
  assert.equal(wrong.writes.length, 0);
});

test('Vite that arrives as transpiled CommonJS (a default export that is the module) is run as well', () => {
  const asDefault = `${VITE}\nexport default { build, __esModule: true };\n`;
  const result = runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD, vite: asDefault }, preload: preload(metafile()) });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.split('\n')[0], 'VITE vite.config.mts warn');
});

test('the page of a paired device can be built elsewhere, as Axiboard Server builds it, its files named from there', async (t) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-genui-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const { buildDeviceGenUi } = await import('../scripts/build-renderer.mjs');
  const metaFile = path.join(made, 'genui-device.json');
  await buildDeviceGenUi({ from: path.join(ROOT, 'server'), outDir: made, metaFile });
  assert.ok(fs.readFileSync(path.join(made, 'genui-device.html'), 'utf8').includes("default-src 'none'"));
  const inputs = Object.keys(JSON.parse(fs.readFileSync(metaFile, 'utf8')).inputs);
  assert.ok(inputs.includes('../src/renderer/genui/device-page.tsx'), inputs.slice(0, 3).join(', '));
});
