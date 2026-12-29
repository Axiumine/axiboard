// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { COMMIT_TIMEOUT_MS, MAX_PATHS, PULL_ACTION_ID, PULL_TIMEOUT_MS, pathBatches, discardFailures, ignoredFolders, editFile, editSave } = require('../shared/src/git-answers.ts');

test('a long list of paths goes in batches, every change in one call', () => {
  assert.deepEqual(pathBatches(null), [null]);
  assert.deepEqual(pathBatches([]), []);
  const paths = Array.from({ length: MAX_PATHS + 1 }, (_, i) => `f${i}`);
  assert.deepEqual(
    pathBatches(paths).map((batch) => batch.length),
    [MAX_PATHS, 1],
  );
});

test('a discard says what it could not trash, or why it did nothing', () => {
  assert.deepEqual(discardFailures({ ok: true }), []);
  assert.deepEqual(discardFailures({ ok: true, failed: [{ path: 'a', error: 'busy' }] }), [{ path: 'a', error: 'busy' }]);
  assert.throws(() => discardFailures({ error: 'locked' }), /locked/);
  assert.throws(() => discardFailures({ ok: false }), /could not discard/);
  assert.throws(() => discardFailures(null), /could not discard/);
});

test('an ignore is done, asks about whole folders, or says why not', () => {
  const folders = [{ path: 'logs/', files: 3 }];
  assert.deepEqual(ignoredFolders({ ok: true }), []);
  assert.deepEqual(ignoredFolders({ ok: false, code: 'FOLDER', folders }), folders);
  assert.throws(() => ignoredFolders({ code: 'FOLDER', error: 'no' }), /no/);
  assert.throws(() => ignoredFolders({ code: 'FOLDER', folders: [], ok: false }), /could not add/);
  assert.throws(() => ignoredFolders(undefined), /could not add/);
});

test('a file to edit comes with its text and version, the staged copy when there is one', () => {
  assert.deepEqual(editFile({ ok: true, content: 'b', base: 'a', version: 'v' }), { content: 'b', base: 'a', version: 'v' });
  assert.deepEqual(editFile({ ok: true, content: 'b', version: 'v' }), { content: 'b', base: 'b', version: 'v' });
  assert.throws(() => editFile({ ok: true, version: 'v' }), /could not open/);
  assert.throws(() => editFile({ ok: true, content: 'b' }), /could not open/);
  assert.throws(() => editFile({ error: 'binary' }), /binary/);
  assert.throws(() => editFile(null), /could not open/);
});

test('a save gives the new version, or says the file changed, or why not', () => {
  assert.deepEqual(editSave({ ok: true, version: 'w' }), { ok: true, version: 'w' });
  assert.deepEqual(editSave({ code: 'CHANGED', error: 'changed' }), { ok: false, changed: true, error: 'changed' });
  assert.deepEqual(editSave({ ok: true }), { ok: false, changed: false, error: 'The computer could not save this file' });
  assert.deepEqual(editSave(null), { ok: false, changed: false, error: 'The computer could not save this file' });
});

test('a commit and a pull are waited for long enough, and a pull has a name to cancel it by', () => {
  assert.equal(COMMIT_TIMEOUT_MS, 10 * 60_000);
  assert.equal(PULL_TIMEOUT_MS, 130_000);
  assert.equal(PULL_ACTION_ID, 'pullCurrentBranch');
});
