// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stage times of a factory job (src/main/factory/engine-core.ts, apply): every stage change closes the open span and
// opens one for the new stage, a final stage opens none, and a job saved before the spans existed starts from its creation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const STEP_MS = 60 * 1000;

/** Every stage runner takes a minute of the clock. */
function slow(h) {
  for (const name of ['intake', 'spec', 'build', 'review', 'approve']) {
    const run = h.deps.stages.impl[name];
    h.deps.stages.impl[name] = async (...args) => {
      h.clock.t += STEP_MS;
      return run(...args);
    };
  }
}

test('a job that goes to the pull request has a span for each stage, each starting where the one before ended', async () => {
  const h = createRig();
  h.enable();
  slow(h);
  const created = new Date(h.clock.t).toISOString();
  h.job();
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'pr-ready');
  const spans = job.stages;
  assert.equal(spans[0].stage, 'queued');
  assert.equal(spans[0].startedAt, created, 'the first span starts at the creation of the job');
  assert.equal(spans.at(-1).stage, 'pr-ready');
  assert.equal(spans.at(-1).endedAt, undefined, 'the stage the job is in is still open');
  for (let i = 0; i < spans.length - 1; i += 1) assert.equal(spans[i].endedAt, spans[i + 1].startedAt);
  assert.ok(spans.some((span) => span.stage === 'build' && Date.parse(span.endedAt) - Date.parse(span.startedAt) >= STEP_MS));
  h.cleanup();
});

test('a job saved before the spans existed gets a first span from its creation, and a stop closes the last one without opening another', async () => {
  const h = createRig();
  h.enable();
  const job = h.job({ stage: 'pr-ready', createdAt: '2026-12-18T09:00:00.000Z' });
  h.clock.t += STEP_MS;
  assert.deepEqual(await h.engine.act(h.P, job.id, { op: 'stop' }), { ok: true });
  const stopped = h.get('001-job');
  assert.equal(stopped.stage, 'stopped');
  assert.deepEqual(stopped.stages, [{ stage: 'pr-ready', startedAt: '2026-12-18T09:00:00.000Z', endedAt: new Date(h.clock.t).toISOString() }]);
  h.cleanup();
});
