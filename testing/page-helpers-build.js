// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The child process of testing/page-helpers.js (esbuild cannot run inside vitest's jsdom): builds each entry given as
// JSON on argv[2] ({ name: source }) into an IIFE and prints { name: text }. argv[3]: the names whose icons are the page's
// ICONS global.
const { build } = require('esbuild');

/** @type {Record<string, string>} */
const entries = JSON.parse(process.argv[2]);
/** @type {string[]} */
const worldIcons = JSON.parse(process.argv[3]);

// ui/icons.ts as the page's ICONS and PICONS globals, read when used.
const SHIM = [
  'const world = (name) => new Proxy({}, {',
  '  get: (_t, key) => (globalThis[name] ? globalThis[name][key] : undefined),',
  '  has: (_t, key) => !!globalThis[name] && key in globalThis[name],',
  '  ownKeys: () => (globalThis[name] ? Reflect.ownKeys(globalThis[name]) : []),',
  '  getOwnPropertyDescriptor: (_t, key) => (globalThis[name] && key in globalThis[name] ? { configurable: true, enumerable: true, value: globalThis[name][key] } : undefined),',
  '});',
  "export const ICONS = world('ICONS');",
  "export const PICONS = world('PICONS');",
  'export function useActionIconSource() {}',
  '',
].join('\n');

/** @type {import('esbuild').Plugin} */
const worldIconsPlugin = {
  name: 'world-icons',
  setup(b) {
    b.onResolve({ filter: /(^|[\\/])icons$/ }, () => ({ path: 'world-icons', namespace: 'world-icons' }));
    b.onLoad({ filter: /.*/, namespace: 'world-icons' }, () => ({ contents: SHIM, loader: 'js' }));
  },
};

/** @type {(e: unknown) => e is { message?: unknown }} */
const hasMessage = (e) => typeof e === 'object' && e !== null && 'message' in e;

(async () => {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [name, contents] of Object.entries(entries)) {
    const result = await build({
      absWorkingDir: process.cwd(),
      stdin: { contents, resolveDir: process.cwd(), loader: 'ts', sourcefile: `page-helper-${name}.ts` },
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: 'chrome140',
      jsx: 'automatic',
      tsconfig: 'tsconfig.renderer.json',
      define: { 'process.env.NODE_ENV': '"production"' },
      write: false,
      logLevel: 'silent',
      plugins: worldIcons.includes(name) ? [worldIconsPlugin] : [],
    });
    out[name] = result.outputFiles[0].text;
  }
  process.stdout.write(JSON.stringify(out));
})().catch((/** @type {unknown} */ err) => {
  process.stderr.write(String((hasMessage(err) && err.message) || err));
  process.exit(1);
});
