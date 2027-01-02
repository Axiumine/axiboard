// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of the lists of sessions, and the move of a plan, from a paired device (src/main/remote-session-folders.ts,
// src/main/remote-plan-move.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createSessionFolders } = require(srcPaths.file('remote-session-folders'));
const { createPlanMove } = require(srcPaths.file('remote-plan-move'));

/** An API over the methods of `make`, whose handlers answer with `answers` and keep what they were asked. */
function setup(make, answers) {
  const asked = [];
  const change = async (channel, ...args) => {
    asked.push([channel, ...args]);
    return answers[channel];
  };
  return { asked, api: createRemoteApi({ getHandler: () => null, localMethods: make(change) }) };
}
const folders = (answers, isThere = true) => setup((change) => createSessionFolders({ change, answers: async () => isThere }), answers);

test('a folder is added to the lists and hidden from them, and nothing else is told of it', async () => {
  const { asked, api } = folders({ 'add-project': { ok: true, folder: '-w-web', projectPath: '/w/web' }, 'remove-project': { ok: true } });
  assert.deepEqual(await api.call('add-project', ['/w/web']), { result: { ok: true } });
  assert.deepEqual(await api.call('remove-project', ['/w/web']), { result: { ok: true } });
  assert.deepEqual(asked, [
    ['add-project', '/w/web'],
    ['remove-project', '/w/web'],
  ]);
});

test('why a folder was not added or hidden is told', async () => {
  const { api } = folders({ 'add-project': { error: 'Path is not a directory' }, 'remove-project': { error: 'The settings are busy' } });
  assert.deepEqual(await api.call('add-project', ['/w/web']), { result: { error: 'Path is not a directory' } });
  assert.deepEqual(await api.call('remove-project', ['/w/web']), { result: { error: 'The settings are busy' } });
});

test('a folder that does not answer is not looked at on the main thread, and what is no full path is refused', async () => {
  const { asked, api } = folders({}, false);
  assert.match((await api.call('add-project', ['/w/away'])).result.error, /not answering/);
  for (const method of ['add-project', 'remove-project']) assert.match((await api.call(method, ['web'])).error, /Wrong parameter/);
  assert.deepEqual(asked, []);
});

test('a plan is moved again: done, or why not, without the folder of its backup', async () => {
  const moved = setup((change) => createPlanMove({ change }), { 'retry-plan-migration': { ok: true, backupDir: '/w/web/.axiboard-backup' } });
  assert.deepEqual(await moved.api.call('retry-plan-migration', ['p1']), { result: { ok: true } });
  assert.deepEqual(moved.asked, [['retry-plan-migration', 'p1']]);
  const failed = setup((change) => createPlanMove({ change }), { 'retry-plan-migration': { error: 'The files cannot be read' } });
  assert.deepEqual(await failed.api.call('retry-plan-migration', ['p1']), { result: { error: 'The files cannot be read' } });
  assert.match((await failed.api.call('retry-plan-migration', [7])).error, /Wrong parameter/);
  assert.equal(failed.api.forwardsEvent('project-plan-straggler'), true);
});
