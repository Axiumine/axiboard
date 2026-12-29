// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A schedule made or changed, and what is asked before a pipeline is retried or cancelled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PipelineSchedule } from '@axiboard/shared/remote/dto-gitlab';
import { actOnPipeline } from '../../../src/views/gitlab/pipeline-page';
import { editSchedule } from '../../../src/views/gitlab/schedules';
import { harness, type Harnessed, type Said } from '../../support/forges';
import { pipeline } from './fixtures';

const set = (said: readonly Said[]): Harnessed => harness({ 'edit-gitlab-pipelines': { ok: true } }, said);
const sent = (h: Harnessed): unknown[] => h.link.callsOf('edit-gitlab-pipelines').map((params) => params[2]);

const SCHEDULE: PipelineSchedule = { id: 9, description: 'Nightly', ref: 'main', cron: '0 2 * * *', timezone: 'Europe/Rome', nextRunAt: null, active: false, owner: null, lastPipeline: null };

test('a new schedule starts from nothing, with a daily time', async () => {
  const h = set([' Night ', 'main', '0 3 * * *', 'UTC', 'yes']);
  await editSchedule(h, null);
  assert.equal(h.asked[0]?.title, 'New schedule');
  assert.deepEqual(
    h.asked.map((one) => one.initial),
    ['', '', '0 1 * * *', 'UTC', 'yes'],
  );
  assert.deepEqual(sent(h), [{ kind: 'schedule-create', description: 'Night', ref: 'main', cron: '0 3 * * *', timezone: 'UTC', active: true }]);
});

test('a schedule is changed from what it holds, and can be turned off', async () => {
  const h = set(['a', 'b', '1 2 3 4 5', 'd', 'no']);
  await editSchedule(h, SCHEDULE);
  assert.equal(h.asked[0]?.title, 'Edit schedule');
  assert.deepEqual(
    h.asked.map((one) => one.initial),
    ['Nightly', 'main', '0 2 * * *', 'Europe/Rome', 'no'],
  );
  assert.deepEqual(sent(h), [{ kind: 'schedule-edit', scheduleId: 9, description: 'a', ref: 'b', cron: '1 2 3 4 5', timezone: 'd', active: false }]);
  const active = set(['a', 'b', '1 2 3 4 5', 'd', 'yes']);
  await editSchedule(active, { ...SCHEDULE, active: true });
  assert.equal(active.asked[4]?.initial, 'yes');
});

test('leaving a question of a schedule sends nothing', async () => {
  for (const said of [[null], ['a', 'b', null], ['a', 'b', '1 2 3 4 5', 'd', null]] as const) {
    const h = set(said);
    await editSchedule(h, SCHEDULE);
    assert.deepEqual(sent(h), []);
  }
});

test('retrying and cancelling a pipeline ask first', async () => {
  const retried = set([true]);
  await actOnPipeline(retried, pipeline({ status: 'failed' }), 'retry');
  assert.match(retried.asked[0]?.text ?? '', /^#41 main\n\n/);
  assert.deepEqual(sent(retried), [{ kind: 'retry-pipeline', pipelineId: 41 }]);
  const kept = set([false]);
  await actOnPipeline(kept, pipeline({ status: 'running' }), 'cancel');
  assert.deepEqual(sent(kept), []);
});

test('an answer the engine would refuse is said and asked again, with what was written', async () => {
  const h = set([' ', 'Night', '', 'main', '0 3', '0 3 * * *', '', 'UTC', 'yes']);
  await editSchedule(h, null);
  assert.deepEqual(
    h.asked.map((one) => one.initial),
    ['', '', '', '', '0 1 * * *', '0 3', 'UTC', '', 'yes'],
  );
  assert.equal(h.notices.length, 4);
  assert.deepEqual(sent(h), [{ kind: 'schedule-create', description: 'Night', ref: 'main', cron: '0 3 * * *', timezone: 'UTC', active: true }]);
});
