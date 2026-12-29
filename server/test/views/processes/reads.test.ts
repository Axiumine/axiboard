// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorText } from '../../../src/views/processes/deps';
import { diskAsk, measureInterval, readGraphs, readProjectDisk, readSessions, readUsage } from '../../../src/views/processes/reads';
import { createFakeLink } from '../../support/fake-link';
import { called } from './support';

test('reads with the methods the phone uses', async () => {
  const link = createFakeLink({ 'get-projects': [{ sessions: [{ sessionId: 's1', projectPath: '/a' }] }], 'get-process-usage': {}, 'get-project-disk-usage': {}, 'get-graph-usage': {}, 'get-disk-folder-children': {} });
  await readUsage(link);
  await readProjectDisk(link);
  await readProjectDisk(link, true);
  await readGraphs(link);
  await readGraphs(link, true);
  const sessions = await readSessions(link);
  await diskAsk(link)('/code', true, 10);
  assert.deepEqual([...sessions.keys()], ['s1']);
  assert.deepEqual(called(link), [['get-process-usage'], ['get-project-disk-usage', false], ['get-project-disk-usage', true], ['get-graph-usage', false], ['get-graph-usage', true], ['get-projects', false], ['get-disk-folder-children', '/code', true, 10]]);
});

test('reads sooner while the computer measures', () => {
  assert.equal(measureInterval(true), 3000);
  assert.equal(measureInterval(false), 10000);
  assert.equal(measureInterval(undefined), 10000);
});

test('the words of what was thrown', () => {
  assert.equal(errorText(new Error('no')), 'no');
  assert.equal(errorText('plain'), 'plain');
});
