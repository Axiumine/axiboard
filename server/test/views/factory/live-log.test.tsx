// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live log of a job: read again while the job runs, one read at a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOG_POLL_MS } from '@axiboard/shared/factory-log-text';
import { VIEWS } from '../../../src/views/factory/index';
import { state } from '../../support/factory-data';
import { show } from '../../support/work';

test('a read in progress is not doubled, and a job with no log yet keeps waiting for one', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const held: (() => void)[] = [];
  let slow = true;
  let answer: unknown = { names: [], text: null };
  const files = (_project: string, _job: string, name: string) => {
    if (slow) return new Promise((resolve) => held.push(() => resolve(answer)));
    return name === '' ? answer : { names: [], text: 'built the thing' };
  };
  const view = await show(VIEWS, { projectId: 'p1', focusOn: { jobId: 'running' } }, { 'get-factory-state': state(), 'read-factory-job-file': files });
  const tick = () => view.run(() => t.mock.timers.tick(LOG_POLL_MS));
  await tick();
  assert.equal(view.link.callsOf('read-factory-job-file').length, 1);
  slow = false;
  await view.run(() => held.forEach((release) => release()));
  await tick();
  await tick();
  assert.ok(view.link.callsOf('read-factory-job-file').length >= 3);
  assert.ok((await view.frame()).includes('Live log'));
  answer = { names: ['build.log'], text: null };
  await tick();
  assert.ok((await view.frame()).includes('built the thing'));
  // A read that fails keeps what was read.
  answer = { error: 'gone' };
  await tick();
  assert.ok((await view.frame()).includes('built the thing'));
  await view.destroy();
});
