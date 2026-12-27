// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// islands-<page>.js in memory: src/renderer/islands/<page>.tsx, which Vite
// builds to out/renderer/islands-<page>.js (the page's module script since
// R24), built here as the classic script it was until R24 (esbuild IIFE, React
// bundled; not minified), for the tests that load a page in jsdom
// (testing/golden/load-legacy.js), without the vendor libraries. Built in a
// child process: esbuild cannot run inside vitest's jsdom environment.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const APP_DIR = path.join(__dirname, '..');
const ISLANDS = path.join(APP_DIR, 'src', 'renderer', 'islands');
/** @type {Map<string, string>} */
const cache = new Map();

/**
 * The entry of islands-<page>.js, or null when the page has none.
 * @param {string} src a script src such as 'islands-file-window.js'
 */
function islandsEntry(src) {
  const page = /^islands-([\w-]+)\.js$/.exec(src)?.[1];
  if (!page) return null;
  for (const ext of ['.tsx', '.ts']) {
    const file = path.join(ISLANDS, page + ext);
    if (fs.existsSync(file)) return path.relative(APP_DIR, file);
  }
  return null;
}

/**
 * The text of islands-<page>.js (built once per process).
 * @param {string} src
 */
function islandsSource(src) {
  const entry = islandsEntry(src);
  if (!entry) throw new Error(`islands-build: no entry for ${src}`);
  const hit = cache.get(entry);
  if (hit !== undefined) return hit;
  // R24: the entry's vendor install (src/renderer/app/install-page-vendors.ts: the editor) stays out: the page's
  // vendor tags are put back where they were (testing/classic/pages.js) and the harness denies, skips or runs them as
  // it always did. R23g: a test world's editor, marked and DOMPurify are the names on its window, which the registry
  // (app/page-vendors.ts) reads (testing/page-vendors-window.js).
  // R23g: the page's globals are no module's any more; the harnesses drive the page by them, so the entry is
  // followed by the globals of the helper scripts the page loaded (testing/page-names/app/page-globals.ts, in the
  // order of the page's old tags: classic/pages.js) and then by the publishers of testing/page-names, in the order of
  // the entry's installs (testing/page-names/README.md).
  const posix = (/** @type {string} */ file) => './' + path.relative(APP_DIR, file).split(path.sep).join('/');
  const page = /^islands-([\w-]+)\.js$/.exec(src)?.[1] ?? '';
  const helpers = require('./classic/pages')
    .removedTags(page)
    .map((/** @type {string} */ tag) => tag.replace(/\.js$/, ''));
  const publishers = require('./page-names').entryPublishers(path.join(APP_DIR, entry));
  const contents = [
    `import ${JSON.stringify(posix(path.join(APP_DIR, entry)))};`,
    `import { installPageGlobals as axPageGlobals } from ${JSON.stringify(posix(path.join(APP_DIR, 'testing', 'page-names', 'app', 'page-globals.ts')))};`,
    ...publishers.map(({ name, mirror }, i) => `import { ${name} as axPageNames${i} } from ${JSON.stringify(posix(mirror))};`),
    `axPageGlobals(${JSON.stringify(helpers)}, window);`,
    ...publishers.map((_, i) => `axPageNames${i}(window);`),
  ].join('\n');
  const BUILD = `
const { build } = require('esbuild');
const vendorsStub = {
  name: 'vendors-stub',
  setup(b) {
    b.onResolve({ filter: /[\\\\/]app[\\\\/]install-page-vendors$/ }, args => ({ path: args.path, namespace: 'vendors-stub' }));
    b.onLoad({ filter: /.*/, namespace: 'vendors-stub' }, () => ({
      contents: 'export const installPageVendors = () => {};\\n',
      loader: 'js',
    }));
  },
};
build({
  absWorkingDir: process.cwd(),
  stdin: { contents: ${JSON.stringify(contents)}, resolveDir: process.cwd(), loader: 'ts', sourcefile: 'islands-entry.ts' },
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome140',
  jsx: 'automatic',
  tsconfig: 'tsconfig.renderer.json',
  // A style sheet a component imports (the generative UI's, in its lazy chunk) is the page's CSS, not these tests' JavaScript.
  loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"' },
  // R23g: the renderer imports xterm and its add-ons; the pages give their own, as globals (testing/xterm-globals.js).
  plugins: [vendorsStub, require(${JSON.stringify(require('node:path').join(__dirname, 'xterm-globals.js'))}).xtermGlobalsPlugin(), require(${JSON.stringify(require('node:path').join(__dirname, 'page-vendors-window.js'))}).pageVendorsWindowPlugin()],
  write: false,
  logLevel: 'silent',
}).then(result => process.stdout.write(result.outputFiles[0].text), err => { process.stderr.write(String(err && err.message || err)); process.exit(1); });
`;
  const env = { ...process.env };
  delete env.NODE_OPTIONS; // plain node: esbuild needs nothing else
  const run = spawnSync(process.execPath, ['-e', BUILD], { cwd: APP_DIR, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`${src} could not be built: ${run.stderr}`);
  cache.set(entry, run.stdout);
  return run.stdout;
}

module.exports = { islandsEntry, islandsSource };
