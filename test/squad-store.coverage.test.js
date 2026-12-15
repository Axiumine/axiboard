// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/squad-store.ts that test/squad-store.test.js leaves out: a squad folder that cannot be read for
// another reason than being new (the error is the caller's, not an empty squad).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createSquadStore } = require(srcPaths.file('squad-store'));

function makeStore(t) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'squads-cov-')), 'squads');
  t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  return { dir, store: createSquadStore({ dir, now: () => Date.UTC(2026, 11, 2, 10, 0, 0) }) };
}

test('a squad without messages or claims is empty, and one whose files cannot be read is an error', (t) => {
  const { dir, store } = makeStore(t);
  assert.deepEqual(store.claims('sq'), []);
  assert.deepEqual(store.unread('sq', 'dev1'), []);
  fs.mkdirSync(path.join(dir, 'sq'), { recursive: true });
  // A folder where claims.json should be, and a file where the messages folder should be.
  fs.mkdirSync(path.join(dir, 'sq', 'claims.json'));
  assert.throws(() => store.claims('sq'), /EISDIR/);
  fs.writeFileSync(path.join(dir, 'sq', 'messages'), 'a file');
  assert.throws(() => store.unread('sq', 'dev1'), /ENOTDIR/);
});
