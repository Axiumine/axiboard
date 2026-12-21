// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds Axiboard Remote into desktop/out: the app exported for the web
// (out/web), the Electron side (out/main.js, out/preload.js) and the icons.
//
//   node desktop/scripts/build.mjs            everything
//   node desktop/scripts/build.mjs --shell    only the Electron side (with Metro serving the app)

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(desktop, '..');
const out = join(desktop, 'out');
const shellOnly = process.argv.includes('--shell');

const version = (file) => JSON.parse(readFileSync(file, 'utf8')).version;
if (version(join(desktop, 'package.json')) !== version(join(root, 'package.json'))) {
  throw new Error('desktop/package.json and package.json must carry the same version');
}

mkdirSync(out, { recursive: true });
await build({
  entryPoints: { main: join(desktop, 'src/main.ts'), preload: join(desktop, 'src/preload.ts') },
  outdir: out,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  sourcemap: 'linked',
  // bufferutil and utf-8-validate are ws's optional native parts: it works without.
  external: ['electron', 'bufferutil', 'utf-8-validate'],
  // Whether the release workflow makes this build (AXIBOARD_RELEASE_BUILD=1): a constant of the bundle, which decides how the app
  // seals its secrets (../src/main/secret-box.ts of the desktop app). The environment of a running app changes nothing.
  define: { __AXIBOARD_RELEASE_BUILD__: String(process.env.AXIBOARD_RELEASE_BUILD === '1') },
  logLevel: 'warning',
});
for (const icon of ['icon.png', 'tray.png', 'tray@2x.png']) {
  if (existsSync(join(desktop, 'build', icon))) copyFileSync(join(desktop, 'build', icon), join(out, icon));
}

if (!shellOnly) {
  const web = join(out, 'web');
  rmSync(web, { recursive: true, force: true });
  execFileSync(process.execPath, [join(root, 'node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', web], { cwd: root, stdio: 'inherit' });
  // The pairing code's reader, where the app looks for it (src/shell/qr-reader.web.ts): never from the network.
  copyFileSync(join(root, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'), join(web, 'zxing_reader.wasm'));
}
