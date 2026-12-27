// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's lists and the drafts are looked up without a call that stops the main process, and a
// path that does not answer (a dead mount) holds neither the list nor Node's threads.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const openedFiles = require(srcPaths.file('src/main/opened-files'));
const { createDraftStore } = require(srcPaths.file('src/main/file-drafts'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'off-main-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Every blocking call on a file under `dir` throws while `job` runs, and a path holding `dead` never answers. */
async function withoutBlockingCalls(job) {
  const real = { statSync: fs.statSync, existsSync: fs.existsSync, readFileSync: fs.readFileSync, stat: fs.promises.stat };
  const inside = (file) => typeof file === 'string' && file.startsWith(dir);
  for (const name of ['statSync', 'existsSync', 'readFileSync']) {
    fs[name] = (file, ...rest) => {
      assert.ok(!inside(file), `${name} stops the main process`);
      return real[name].call(fs, file, ...rest);
    };
  }
  const hung = [];
  fs.promises.stat = (file, ...rest) => (String(file).includes('dead') ? new Promise((resolve, reject) => hung.push(reject)) : real.stat.call(fs.promises, file, ...rest));
  try {
    return await job();
  } finally {
    Object.assign(fs, { statSync: real.statSync, existsSync: real.existsSync, readFileSync: real.readFileSync });
    fs.promises.stat = real.stat;
    for (const reject of hung) reject(new Error('the system gave up'));
  }
}

test('the opened and pinned files are described without stopping the app, a dead one as unreachable', { timeout: 30000 }, async () => {
  const alive = path.join(dir, 'alive.md');
  const dead = path.join(dir, 'dead.md');
  fs.writeFileSync(alive, 'text');
  const state = {
    opened: [
      { filePath: dead, openedAt: '2026-01-01T00:00:00.000Z' },
      { filePath: alive, openedAt: '2026-01-01T00:00:00.000Z' },
    ],
    pinned: [dead],
  };

  const described = await withoutBlockingCalls(() => openedFiles.describeOpenedFiles(() => state));

  assert.deepEqual(
    described.opened.map((file) => [file.filename, file.exists]),
    [
      ['dead.md', false],
      ['alive.md', true],
    ],
  );
  assert.equal(described.opened[0].modified, null);
  assert.deepEqual(
    described.pinned.map((file) => file.exists),
    [false],
  );
});

test('the drafts are listed without stopping the app', { timeout: 30000 }, async () => {
  const store = path.join(dir, 'drafts');
  const file = path.join(dir, 'edited.md');
  fs.writeFileSync(file, 'text');
  createDraftStore({ dir: store }).set(file, { content: 'unsaved', base: 'text' });

  // A store of a new run, which finds the draft on disk.
  const listed = await withoutBlockingCalls(() => createDraftStore({ dir: store }).list());

  assert.deepEqual(
    listed.map((draft) => [draft.filePath, draft.exists]),
    [[file, true]],
  );
});
