#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds dist/: the engine (build-engine.mjs), and the interface, an ES module with OpenTUI and React left outside (their
// native parts load from node_modules).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEngine } from './build-engine.mjs';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

fs.rmSync(path.join(SERVER, 'dist'), { recursive: true, force: true });
await buildEngine(SERVER);

// Without an interface (src/index.tsx), the engine alone, until a signal stops it.
const headless = `
import { startEngine } from './engine/start';
const engine = await startEngine().catch((err) => {
  process.stderr.write(err.message + '\\n');
  process.exit(1);
});
process.stdout.write('Axiboard Server ' + engine.version + ' is running on ' + engine.dataDir + '. SIGTERM or Ctrl+C stops it.\\n');
`;
const input = fs.existsSync(path.join(SERVER, 'src', 'index.tsx')) ? { entryPoints: { 'tui/index': 'src/index.tsx' }, outdir: 'dist/out', outExtension: { '.js': '.mjs' } } : { stdin: { contents: headless, resolveDir: path.join(SERVER, 'src'), loader: /** @type {const} */ ('ts') }, outfile: 'dist/out/tui/index.mjs' };

await esbuild.build({
  absWorkingDir: SERVER,
  ...input,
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
