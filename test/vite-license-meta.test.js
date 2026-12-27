// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The renderer build's metafile (scripts/vite-license-meta.mjs): what every
// file Vite writes has inside, in the shape of esbuild's metafiles, so that
// scripts/third-party-notices.js reads it as it reads the others.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../scripts/vite-license-meta.mjs')).href);
const APP = path.join(path.sep, 'work', 'app');

test('an input is named by its path from the app folder, with forward slashes', async () => {
  const { inputKey } = await load();
  assert.equal(inputKey(path.join(APP, 'node_modules', '@xterm', 'xterm', 'lib', 'xterm.mjs'), APP), 'node_modules/@xterm/xterm/lib/xterm.mjs');
  assert.equal(inputKey(path.join(APP, 'src', 'renderer', 'islands', 'index.tsx') + '?used', APP), 'src/renderer/islands/index.tsx');
  assert.equal(inputKey(path.join(APP, 'shared', 'src', 'file-icons.ts'), APP), 'shared/src/file-icons.ts');
  // A file outside the app folder: the path climbs out of it, as esbuild writes it.
  assert.equal(inputKey(path.join(APP, '..', 'other', 'src', 'a.ts'), APP), '../other/src/a.ts');
});

test('a module Vite or Rolldown adds of their own is given to its package', async () => {
  const { inputKey } = await load();
  assert.equal(inputKey('\0vite/preload-helper.js', APP), 'node_modules/vite/preload-helper.js');
  assert.equal(inputKey('\0rolldown/runtime.js', APP), 'node_modules/rolldown/runtime.js');
});

test('every chunk lists its modules, every asset the files it was made from, under out/-relative paths', async () => {
  const { bundleMeta } = await load();
  const outDir = path.join(APP, 'out', 'renderer');
  const meta = bundleMeta(
    {
      'islands-index.js': {
        type: 'chunk',
        fileName: 'islands-index.js',
        code: 'abc',
        modules: {
          [path.join(APP, 'src', 'renderer', 'islands', 'index.tsx')]: { renderedLength: 2 },
          [path.join(APP, 'node_modules', 'react', 'index.js')]: { renderedLength: 1 },
        },
      },
      'chunks/state-1a2b.js': {
        type: 'chunk',
        fileName: 'chunks/state-1a2b.js',
        code: 'xy',
        modules: { [path.join(APP, 'node_modules', '@codemirror', 'state', 'dist', 'index.js')]: { renderedLength: 2 } },
      },
      'index.html': { type: 'asset', fileName: 'index.html', source: '<html>', originalFileNames: ['index.html'] },
    },
    { appDir: APP, outDir },
  );
  assert.deepEqual(meta.inputs, {});
  assert.deepEqual(meta.outputs['out/renderer/islands-index.js'], {
    inputs: { 'src/renderer/islands/index.tsx': { bytesInOutput: 2 }, 'node_modules/react/index.js': { bytesInOutput: 1 } },
    bytes: 3,
  });
  assert.deepEqual(Object.keys(meta.outputs['out/renderer/chunks/state-1a2b.js'].inputs), ['node_modules/@codemirror/state/dist/index.js']);
  assert.equal(meta.outputs['out/renderer/index.html'].bytes, 6);
});

test('the plugin writes the metafile, with the files copied beside the bundle, each from its source', async () => {
  const { default: licenseMeta } = await load();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vite-license-meta-'));
  try {
    const outDir = path.join(dir, 'out', 'renderer');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'style.css'), 'body{}');
    const metaFile = path.join(dir, 'build', 'licenses', 'meta', 'renderer.json');
    const plugin = licenseMeta({
      appDir: dir,
      outDir,
      metaFile,
      copied: () => ({ [path.join(outDir, 'style.css')]: path.join(dir, 'src', 'renderer', 'legacy', 'style.css') }),
    });
    plugin.generateBundle.call(
      null,
      {},
      {
        'islands-stats.js': { type: 'chunk', fileName: 'islands-stats.js', code: 'x', modules: { [path.join(dir, 'src', 'renderer', 'islands', 'stats.tsx')]: { renderedLength: 1 } } },
      },
    );
    plugin.closeBundle.call(null);
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    assert.deepEqual(Object.keys(meta.outputs).sort(), ['out/renderer/islands-stats.js', 'out/renderer/style.css']);
    assert.deepEqual(meta.outputs['out/renderer/style.css'], { inputs: { 'src/renderer/legacy/style.css': { bytesInOutput: 6 } }, bytes: 6 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a chunk without modules, a module without a size, an asset of bytes or without source files are told as they are', async () => {
  const { bundleMeta } = await load();
  const outDir = path.join(APP, 'out', 'renderer');
  const meta = bundleMeta(
    {
      'empty.js': { type: 'chunk', fileName: 'empty.js', code: '' },
      'sized.js': { type: 'chunk', fileName: 'sized.js', code: 'ab', modules: { [path.join(APP, 'src', 'a.ts')]: {} } },
      'font.woff2': { type: 'asset', fileName: 'font.woff2', source: new Uint8Array([1, 2, 3, 4]), originalFileNames: ['node_modules/f/font.woff2'] },
      'made.txt': { type: 'asset', fileName: 'made.txt', source: 'text' },
    },
    { appDir: APP, outDir },
  );
  assert.deepEqual(meta.outputs['out/renderer/empty.js'], { inputs: {}, bytes: 0 });
  assert.deepEqual(meta.outputs['out/renderer/sized.js'].inputs, { 'src/a.ts': { bytesInOutput: 0 } });
  assert.deepEqual(meta.outputs['out/renderer/font.woff2'], { inputs: { 'node_modules/f/font.woff2': { bytesInOutput: 4 } }, bytes: 4 });
  assert.deepEqual(meta.outputs['out/renderer/made.txt'], { inputs: {}, bytes: 4 });
});

test('the plugin writes nothing when no bundle was made, and needs no list of copied files', async () => {
  const { default: licenseMeta } = await load();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vite-license-meta-'));
  try {
    const metaFile = path.join(dir, 'meta', 'renderer.json');
    const plugin = licenseMeta({ appDir: dir, outDir: path.join(dir, 'out'), metaFile });
    plugin.closeBundle.call(null);
    assert.equal(fs.existsSync(metaFile), false);
    plugin.generateBundle.call(null, {}, { 'a.js': { type: 'chunk', fileName: 'a.js', code: 'x', modules: {} } });
    plugin.closeBundle.call(null);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(metaFile, 'utf8')).outputs), ['out/a.js']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
