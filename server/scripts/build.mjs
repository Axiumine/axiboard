#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds dist/: the interface, an ES module with OpenTUI and React left outside (their native parts load from node_modules).
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

await esbuild.build({
  absWorkingDir: SERVER,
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
