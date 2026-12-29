// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the interface starts the engine with: the bundle beside its own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import desktop from '../../src/engine/desktop.cjs';
import { start } from '../../src/engine/entry.ts';
import { loadBundle, startEngine } from '../../src/engine/start.ts';

function bundle(t, code) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-start-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const file = path.join(made, 'engine.cjs');
  fs.writeFileSync(file, code);
  return file;
}

test('the engine the bundle starts is given back', async (t) => {
  const file = bundle(t, "module.exports.start = async () => ({ version: '1.2.3' });");
  assert.deepEqual(await startEngine(() => loadBundle(file)), { version: '1.2.3' });
});

test('a build with no engine says so', async (t) => {
  const file = bundle(t, 'module.exports = {};');
  await assert.rejects(
    startEngine(() => loadBundle(file)),
    /npm run build/,
  );
  await assert.rejects(startEngine(), /Cannot find module/);
});

test("the bundle's entry boots the engine on this computer's parts", async (t) => {
  t.mock.method(desktop, 'holdDataFolder', (app) => `held for the ${app}`);
  await assert.rejects(start(), /held for the server/);
});
