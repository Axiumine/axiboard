// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Queueing work and the autopilot (src/main/factory/engine-actions.ts, autopilot.ts): one request per work item at a time,
// the folder a request names, how often the autopilot reads the issues and what it does with a mark that has no item.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const CONSENT_AT = '2026-12-01T00:00:00.000Z';
const keys = (h) => h.engine.state(h.P).jobs.map((j) => j.item.key);

test('two requests for the same work item at once make one job: the second is left out while the first reads the item', async () => {
  const h = createRig();
  h.enable();
  h.item('todo:a');
  h.item('todo:b');
  const gate = h.gate();
  const get = h.deps.sources.get;
  h.deps.sources.get = async (...args) => {
    await gate.promise;
    return get(...args);
  };
  const first = h.engine.enqueue(h.P, ['todo:a']);
  const second = h.engine.enqueue(h.P, ['todo:a', 'todo:b']);
  gate.release();
  assert.deepEqual(await first, { ok: true, jobs: ['001-item-a'] });
  assert.deepEqual(await second, { ok: true, jobs: ['002-item-b'] });
  assert.deepEqual(keys(h), ['todo:a', 'todo:b']);
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a']), { ok: true, jobs: [] }, 'and once the first is queued it has an open job');
  await h.settle();
  h.cleanup();
});

test('a request that fails lets go of its keys: the next one for the same item goes through', async () => {
  const h = createRig();
  h.enable();
  h.item('todo:a');
  h.deps.sources.get = async () => {
    throw new Error('gh is down');
  };
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a']), { error: 'gh is down' });
  h.deps.sources.get = async () => h.items.get('todo:a');
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a']), { ok: true, jobs: ['001-item-a'] });
  h.deps.sources.get = async () => null;
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:z']), { error: 'There is no work item todo:z.' });
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:z']), { error: 'There is no work item todo:z.' });
  await h.settle();
  h.cleanup();
});

test("the folder of a request wins over the folder of the item and the default, and must be one of the project's", async () => {
  const h = createRig({ projectFolders: () => ['/repo', '/second'] });
  h.enable();
  h.item('todo:a');
  h.item('plan:b', { folder: '/repo' });
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a', 'plan:b'], { folder: '/second' }), { ok: true, jobs: ['001-item-a', '002-item-b'] });
  assert.deepEqual([h.get('001-item-a').folder, h.get('002-item-b').folder], ['/second', '/second']);
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a'], { folder: '/elsewhere' }), { error: "That folder is not one of the project's folders." });
  h.item('todo:c');
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:c'], { level: 'spec', folder: '/repo' }), { ok: true, jobs: ['003-item-c'] });
  assert.deepEqual([h.get('003-item-c').folder, h.get('003-item-c').level], ['/repo', 'spec']);
  assert.equal(h.engine.state(h.P).jobs.length, 3);
  await h.settle();
  h.cleanup();
});

test('the autopilot reads the labeled issues at most every minute, and keeps what it read in between', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, dailyJobs: 10 });
  h.item('issue:7');
  h.item('issue:8');
  let reads = 0;
  h.deps.sources.trustedIssues = async () => {
    reads += 1;
    return reads === 1 ? [h.items.get('issue:7')] : [h.items.get('issue:7'), h.items.get('issue:8')];
  };
  await h.settle();
  assert.equal(reads, 1, 'many ticks make one read');
  assert.deepEqual(keys(h), ['issue:7']);
  h.clock.t += 59_000;
  await h.settle();
  assert.equal(reads, 1);
  h.clock.t += 2_000;
  await h.settle();
  assert.equal(reads, 2);
  assert.deepEqual(keys(h), ['issue:7', 'issue:8']);
  h.cleanup();
});

test('switching the autopilot on reads the issues at once, even when they were read a few seconds before', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, dailyJobs: 10 });
  h.item('issue:7');
  let reads = 0;
  h.deps.sources.trustedIssues = async () => {
    reads += 1;
    return reads === 1 ? [] : [h.items.get('issue:7')];
  };
  await h.settle();
  assert.equal(reads, 1);
  h.clock.t += 10_000;
  await h.settle();
  assert.equal(reads, 1, 'still the first read');
  h.engine.revoke(h.P, 'autopilot');
  assert.deepEqual(h.engine.consent(h.P, 'autopilot'), { ok: true });
  await h.settle();
  assert.equal(reads, 2, 'the new consent is newer than the read');
  assert.deepEqual(keys(h), ['issue:7']);
  h.cleanup();
});

test('a read of the issues that failed is not repeated before the minute is over either', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  let reads = 0;
  h.deps.sources.trustedIssues = async () => {
    reads += 1;
    throw new Error('rate limit');
  };
  await h.settle();
  await h.settle();
  assert.equal(reads, 1);
  assert.deepEqual(h.logs(), ['factory: issues of p1: rate limit']);
  h.cleanup();
});

test('a marked work item that no longer exists is logged once, and tried again only when the marks change', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  h.engine.setMark(h.P, 'todo:ghost', true);
  await h.settle();
  await h.settle();
  h.clock.t += 60_000;
  await h.settle();
  assert.deepEqual(h.logs(), ['factory: autopilot todo:ghost: There is no work item todo:ghost.']);
  h.item('todo:ghost');
  await h.settle();
  assert.deepEqual(keys(h), [], 'it is ignored while the marks stay as they are');
  h.engine.setMark(h.P, 'todo:other', true);
  h.item('todo:other');
  await h.settle();
  assert.deepEqual(keys(h), ['todo:ghost', 'todo:other'], 'a change of the marks gives it another chance');
  h.cleanup();
});

test('an error of a work item that is not a missing one is tried again every tick', async () => {
  const h = createRig({ defaultFolder: () => null });
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT });
  h.item('todo:a');
  h.engine.setMark(h.P, 'todo:a', true);
  await h.settle();
  await h.settle();
  assert.ok(h.logs().filter((line) => line === 'factory: autopilot todo:a: No folder is set for todo:a.').length >= 2);
  h.cleanup();
});

test('the autopilot counts the jobs waiting in the queue against the day, so a backlog does not pile up', async () => {
  const h = createRig();
  h.enable({ autopilot: true, autopilotConsentAt: CONSENT_AT, dailyJobs: 2, concurrency: 1 });
  for (const key of ['todo:a', 'todo:b', 'todo:c', 'todo:d']) {
    h.item(key);
    h.engine.setMark(h.P, key, true);
  }
  h.deps.stages.impl.intake = async () => {
    throw new Error('stop');
  };
  await h.settle();
  assert.deepEqual(keys(h), ['todo:a', 'todo:b']);
  h.cleanup();
});
