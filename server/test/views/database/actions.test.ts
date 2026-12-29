// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactNow, deleteOld } from '../../../src/views/database/actions';
import { acting, called, fails } from '../processes/support';

const asked = { projectId: 'p', day: '2026-01-02', parts: ['plan' as const], counts: ['1 phase'] };

test('compacting says the size before and after', async () => {
  const deps = acting({ 'compact-database': { before: 2048, after: 1024 } });
  assert.equal(await compactNow(deps), 'It took 2 KB, now 1 KB.');
});

test('compacting that fails says why', async () => {
  const deps = acting({ 'compact-database': { error: 'busy' } });
  assert.equal(await compactNow(deps), null);
  assert.deepEqual(deps.notices, ['error: It was not compacted. busy']);
});

test('old data is deleted only after a yes', async () => {
  const no = acting({}, false);
  assert.equal(await deleteOld(no, asked), null);
  assert.deepEqual(called(no.link), []);
  assert.equal(no.asked[0]?.title, 'Delete what is from before 2026-01-02?');
  assert.equal(no.asked[0].danger, true);
  const answer = { deleted: {}, canCompact: true };
  const yes = acting({ 'delete-old-project-data': answer });
  assert.deepEqual(await deleteOld(yes, asked), answer);
});

test('a delete that fails says why', async () => {
  const deps = acting({ 'delete-old-project-data': fails('locked') });
  assert.equal(await deleteOld(deps, asked), null);
  assert.deepEqual(deps.notices, ['error: locked']);
});
