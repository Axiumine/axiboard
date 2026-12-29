#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds dist/: the engine (build-engine.mjs), and the interface, an ES module with OpenTUI and React left outside (their
// native parts load from node_modules).
// What is inside each bundle goes in dist/licenses/meta, for the licences (third-party-notices.mjs): every bundle writes it.
//
//   node scripts/build.mjs [folder]   (npm run build; the folder of server/ is this one's parent when none is given)
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildEngine } from './build-engine.mjs';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Keeps the metafile of a bundle as dist/licenses/meta/<name>.json. */
function describe(/** @type {string} */ folder, /** @type {string} */ name, /** @type {{ metafile?: import('esbuild').Metafile }} */ { metafile }) {
  const meta = path.join(folder, 'dist', 'licenses', 'meta');
  fs.mkdirSync(meta, { recursive: true });
  fs.writeFileSync(path.join(meta, `${name}.json`), JSON.stringify(metafile));
}

/** Without an interface (src/index.tsx), the engine alone, until a signal stops it. */
const HEADLESS = `
import { startEngine } from './engine/start';
const engine = await startEngine().catch((err) => {
  process.stderr.write(err.message + '\\n');
  process.exit(1);
});
process.stdout.write('Axiboard Server ' + engine.version + ' is running on ' + engine.dataDir + '. SIGTERM or Ctrl+C stops it.\\n');
`;

/** @returns {import('esbuild').BuildOptions} what the interface is built from */
function input(/** @type {string} */ folder) {
  if (fs.existsSync(path.join(folder, 'src', 'index.tsx'))) return { entryPoints: { 'tui/index': 'src/index.tsx' }, outdir: 'dist/out', outExtension: { '.js': '.mjs' } };
  return { stdin: { contents: HEADLESS, resolveDir: path.join(folder, 'src'), loader: 'ts' }, outfile: 'dist/out/tui/index.mjs' };
}

export async function build(folder = SERVER) {
  fs.rmSync(path.join(folder, 'dist'), { recursive: true, force: true });
  // A folder a test makes has no engine to build.
  if (fs.existsSync(path.join(folder, 'src', 'engine', 'entry.ts'))) await buildEngine(folder);
  const interfaceBundle = await esbuild.build({
    ...input(folder),
    absWorkingDir: folder,
    metafile: true,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node26',
    jsx: 'automatic',
    jsxImportSource: '@opentui/react',
    external: ['@opentui/*', 'react', 'react/*'],
    alias: { '@axiboard/shared': path.join(SERVER, '..', 'shared', 'src') },
    sourcemap: 'linked',
    logLevel: 'warning',
  });
  describe(folder, 'tui', interfaceBundle);
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(process.argv[2]);
}
