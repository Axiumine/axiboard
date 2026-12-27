// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

// What island code may import from the editor (factories.ts, <CodeEditor>,
// <MergeView>) reaches the editor through the bundle's globals only: bundled as
// the islands are, it carries no @codemirror package and none of the editor's
// modules, whose second copy would be foreign to the editor's instances.
test("the editor's facade and wrappers bundle no CodeMirror and none of the editor's modules", () => {
  const entries = ['src/renderer/editor/factories.ts', 'src/renderer/editor/CodeEditor.tsx', 'src/renderer/editor/MergeView.tsx'];
  const result = buildSync({
    absWorkingDir: srcPaths.ROOT,
    entryPoints: entries.map(srcPaths.file),
    bundle: true,
    write: false,
    outdir: 'out/facade-check',
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    tsconfig: srcPaths.file('tsconfig.renderer.json'),
    metafile: true,
    logLevel: 'silent',
  });
  const inputs = Object.keys(result.metafile.inputs);
  assert.deepEqual(
    inputs.filter((file) => /node_modules\/(@codemirror|@lezer)\//.test(file)),
    [],
  );
  assert.deepEqual(inputs.filter((file) => file.startsWith('src/renderer/editor/')).sort(), entries.slice().sort());
});
