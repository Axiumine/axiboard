#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds dist/: the interface, an ES module with OpenTUI and React left outside (their native parts load from node_modules).
//
//   node scripts/build.mjs [folder]   (npm run build; the folder of server/ is this one's parent when none is given)
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function build(folder = SERVER) {
  await esbuild.build({
    absWorkingDir: folder,
    entryPoints: { 'tui/index': 'src/index.tsx' },
    outdir: 'dist/out',
    outExtension: { '.js': '.mjs' },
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
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(process.argv[2]);
}
