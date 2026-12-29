// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/build.mjs, on a folder made for the test: one entry, JSX, React and OpenTUI left outside.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../../scripts/build.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/build.mjs', import.meta.url));

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-build-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'src'));
  writeFileSync(join(folder, 'src', 'index.tsx'), 'export const box = <box />;\n');
  return folder;
}

const built = (folder) => readFileSync(join(folder, 'dist', 'out', 'tui', 'index.mjs'), 'utf8');

test('the interface is built as an ES module that leaves OpenTUI outside', async (t) => {
  const folder = fixture(t);
  await build(folder);
  assert.match(built(folder), /from "@opentui\/react\/jsx-runtime"/);
  const meta = JSON.parse(readFileSync(join(folder, 'dist', 'licenses', 'meta', 'tui.json'), 'utf8'));
  assert.ok('dist/out/tui/index.mjs' in meta.outputs);
});

test('the command line builds the folder it is given', (t) => {
  const folder = fixture(t);
  const run = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, folder], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(built(folder), /jsx-runtime/);
});
