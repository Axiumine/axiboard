// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compact, deleteParts, readProjectData, readSpace } from '../../../src/views/database/data';
import { createFakeLink } from '../../support/fake-link';
import { called } from '../processes/support';

test('reads and changes with the methods the phone uses', async () => {
  const space = { bytes: 1, freeBytes: 0, parts: [], compacting: false };
  const link = createFakeLink({ 'get-database-space': space, 'get-project-data': { bytes: 1, old: null }, 'compact-database': { before: 2, after: 1 }, 'delete-old-project-data': { deleted: {}, canCompact: false } });
  assert.deepEqual(await readSpace(link), space);
  await readProjectData(link, 'p');
  await readProjectData(link, 'p', '2026-01-02');
  await compact(link);
  await deleteParts(link, { projectId: 'p', day: '2026-01-02', parts: ['plan'] });
  assert.deepEqual(called(link), [['get-database-space'], ['get-project-data', 'p', null], ['get-project-data', 'p', '2026-01-02'], ['compact-database'], ['delete-old-project-data', 'p', '2026-01-02', ['plan']]]);
});

test('a refusal of the computer is thrown', async () => {
  const link = createFakeLink({ 'get-database-space': { error: 'no database' } });
  await assert.rejects(readSpace(link), /no database/);
});
