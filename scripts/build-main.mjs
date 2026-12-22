#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds the main side of the app with esbuild (npm run build:main):
//
//   out/main/index.js        the main process (package.json "main"), from src/main/index.ts
//   out/main/agent-guard.js  the guard Claude hooks run, through the root agent-guard.js stub
//   out/main/btw-hook.js     the hook that saves /btw answers, through the root btw-hook.js stub
//   out/main/ide-bridge.js   the IDE bridge, a process that keeps the sessions' IDE servers across restarts
//   out/workers/<name>.js    the worker threads, from src/workers/
//   out/preload/index.js     the preload of every window, from src/preload/index.ts
//
// CommonJS for Node 24 (Electron 41). Packages stay in node_modules
// (external), so the native modules and electron-builder's copy of
// node_modules work as before. The preload runs sandboxed, where only
// `electron` can be required: its build stops on any Node built-in.
// Metafiles go to build/licenses/meta/ for third-party-notices.js.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const META_DIR = path.join(APP_DIR, 'build', 'licenses', 'meta');
const rel = (/** @type {string[]} */ ...parts) => path.join(...parts);

const workers = fs.readdirSync(path.join(APP_DIR, 'src', 'workers'))
  .filter((f) => /\.(ts|js)$/.test(f))
  .map((f) => f.replace(/\.(ts|js)$/, ''));
const entry = (/** @type {string} */ dir, /** @type {string} */ name) => {
  const found = ['.ts', '.js'].map((ext) => rel('src', dir, name + ext)).find((f) => fs.existsSync(path.join(APP_DIR, f)));
  if (!found) throw new Error(`build-main: no src/${dir}/${name}.ts or .js`);
  return found;
};

/** @satisfies {import('esbuild').BuildOptions} */
const common = {
  absWorkingDir: APP_DIR,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node24',
  sourcemap: 'linked',
  metafile: true,
  logLevel: 'warning',
  // A .ts file with ESM `export`s that also assigns module.exports would set the
  // bundle's own exports instead of its own: stop the build on it.
  logOverride: { 'commonjs-variable-in-esm': 'error' },
};

const main = await esbuild.build({
  ...common,
  entryPoints: {
    'main/index': entry('main', 'index'),
    'main/agent-guard': entry('main', 'agent-guard'),
    'main/btw-hook': entry('main', 'btw-hook'),
    'main/ide-bridge': entry('main', 'ide-bridge'),
    ...Object.fromEntries(workers.map((w) => [`workers/${w}`, entry('workers', w)])),
  },
  outdir: 'out',
  packages: 'external',
  external: ['electron', 'original-fs'],
  // Whether the release workflow makes this build (AXIBOARD_RELEASE_BUILD=1): a constant of the bundle, which decides how the app
  // seals its secrets (src/main/secret-box.ts). The environment of a running app changes nothing.
  define: { __AXIBOARD_RELEASE_BUILD__: String(process.env.AXIBOARD_RELEASE_BUILD === '1') },
});

const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
/** @type {import('esbuild').Plugin} */
const noNodeBuiltins = {
  name: 'no-node-builtins',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.path.startsWith('node:') || builtins.has(args.path)) {
        return { errors: [{ text: `the preload runs sandboxed: it cannot load '${args.path}' (only 'electron')` }] };
      }
      return undefined;
    });
  },
};

const preload = await esbuild.build({
  ...common,
  entryPoints: { 'preload/index': entry('preload', 'index') },
  outdir: 'out',
  external: ['electron'],
  plugins: [noNodeBuiltins],
});

fs.mkdirSync(META_DIR, { recursive: true });
fs.writeFileSync(path.join(META_DIR, 'main.json'), JSON.stringify(main.metafile));
fs.writeFileSync(path.join(META_DIR, 'preload.json'), JSON.stringify(preload.metafile));
const outputs = [...Object.keys(main.metafile.outputs), ...Object.keys(preload.metafile.outputs)].filter((f) => !f.endsWith('.map'));
console.log(`build-main: ${outputs.join(', ')}`);
