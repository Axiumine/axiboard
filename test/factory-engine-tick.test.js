// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The daily cap of the engine's tick (src/main/factory/engine-tick.ts): a job counts for the day it left the queue, not the
// day it was created, and the cap holds for every start, whoever queued the job.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const DAY = 24 * 3600 * 1000;
const stages = (h) => h.engine.state(h.P).jobs.map((job) => job.stage);
const reject = async () => ({ outcome: { stage: 'intake', decision: 'REJECT' }, output: { decision: 'REJECT', risk: 'low', surfaces: [], dependsOn: [], why: 'w' }, costUsd: 0 });

test('a job leaving the queue is stamped with the moment it started, and the stamp stays', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = reject;
  h.job({ seq: 1 });
  assert.equal(h.get('001-job').startedAt, undefined);
  await h.settle();
  assert.equal(h.get('001-job').startedAt, '2026-12-18T10:00:00.000Z');
  h.clock.t += DAY;
  await h.settle();
  assert.equal(h.get('001-job').startedAt, '2026-12-18T10:00:00.000Z');
  h.cleanup();
});

test('the cap counts the jobs that started today: a job queued days ago starts, and counts, today', async () => {
  const h = createRig();
  h.enable({ concurrency: 3, dailyJobs: 2 });
  h.deps.stages.impl.intake = reject;
  const old = new Date(h.clock.t - 5 * DAY).toISOString();
  for (let seq = 1; seq <= 4; seq += 1) h.job({ seq, createdAt: old, updatedAt: old });
  await h.settle();
  assert.deepEqual(stages(h), ['rejected', 'rejected', 'queued', 'queued'], 'two start today, the others wait for tomorrow');
  assert.equal(h.engine.state(h.P).startedToday, 2);
  h.clock.t += DAY;
  await h.settle();
  assert.deepEqual(stages(h), ['rejected', 'rejected', 'rejected', 'rejected']);
  h.cleanup();
});

test('the cap holds for jobs a person queued, and a job started yesterday does not use today', async () => {
  const h = createRig();
  h.enable({ concurrency: 3, dailyJobs: 1 });
  h.deps.stages.impl.intake = reject;
  h.item('todo:a');
  h.item('todo:b');
  h.job({ seq: 1, stage: 'rejected', startedAt: new Date(h.clock.t - DAY).toISOString() });
  await h.engine.enqueue(h.P, ['todo:a', 'todo:b']);
  await h.settle();
  assert.deepEqual(stages(h), ['rejected', 'rejected', 'queued']);
  h.cleanup();
});
