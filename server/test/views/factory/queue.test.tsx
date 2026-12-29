// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run the queue" and "Run one item", and the timeline of the jobs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timelineOf } from '../../../src/views/factory/timeline-model';
import { VIEWS } from '../../../src/views/factory/index';
import { items, job, settings, state } from '../../support/factory-data';
import { show } from '../../support/work';

const WORK = (_project: string, source: 'plan' | 'todo' | 'issue') => items(source);

const open = (screen: string, factory = state(), more: Parameters<typeof show>[2] = {}) => show(VIEWS, { projectId: 'p1', focusOn: { screen } }, { 'get-factory-state': factory, 'factory-action': { ok: true }, 'get-factory-work-items': WORK, ...more }, { height: 40 });

const actions = (view: Awaited<ReturnType<typeof open>>): unknown[] => view.link.callsOf('factory-action').map(([, action]) => action);

test('the queue runs what is marked, in the order picked, at the level and folder chosen', async () => {
  const view = await open('queue');
  await view.press('right');
  assert.ok((await view.frame()).includes('A marked todo'));
  await view.press('down', 'space', 'space', 'space', 'shift+up');
  assert.ok((await view.frame()).includes('[1] Another todo'));
  await view.press('shift+down', 'l');
  await view.answer(null);
  await view.press('l');
  await view.answer('spec');
  await view.press('d');
  await view.answer(null);
  await view.press('d');
  await view.answer('/p');
  await view.press('return');
  assert.match(view.asked(), /• A marked todo\n• Another todo/);
  await view.answer(false);
  assert.deepEqual(actions(view), []);
  await view.press('return');
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'enqueue', keys: ['todo:t1', 'todo:t2'], level: 'spec', folder: '/p' }]);
  await view.destroy();
});

test('one item only: the one picked, else the one under the cursor, never a mark that was not looked at', async () => {
  const none = await open('one', state(), { 'get-factory-work-items': [] });
  await none.press('return');
  assert.match(none.noticed(), /Nothing is picked/);
  await none.destroy();
  const view = await open('one');
  await view.press('return');
  assert.match(view.asked(), /• A plan item/);
  await view.answer(false);
  await view.press('right', 'down', 'return');
  assert.match(view.asked(), /• Another todo/);
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'enqueue', keys: ['todo:t2'], level: 'pr' }]);
  await view.destroy();
  const picked = await open('one');
  await picked.press('right', 'space', 'down', 'space', 'up', 'return');
  assert.match(picked.asked(), /• Another todo/);
  await picked.answer(true);
  assert.deepEqual(actions(picked), [{ op: 'enqueue', keys: ['todo:t2'], level: 'pr' }]);
  await picked.destroy();
});

test('an item with a job cannot be picked, a bot can be trusted, a list that fails says why', async () => {
  const busy = state({ jobs: [job({ itemKey: 'plan:p1' })] });
  const view = await open('queue', busy);
  assert.ok((await view.frame()).includes('[-] A plan item'));
  await view.press('space', 'right', 'right');
  assert.ok((await view.frame()).includes('A bot issue'));
  await view.press('t');
  assert.match(view.asked(), /Trust robot\[bot\]\?/);
  await view.answer(false);
  assert.deepEqual(actions(view), []);
  await view.press('t');
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'trust-bot', login: 'robot[bot]' }]);
  await view.destroy();
  const failed = await open('queue', state(), { 'get-factory-work-items': { error: 'No GitHub' } });
  assert.ok((await failed.frame()).includes('No GitHub'));
  await failed.press('escape');
  assert.ok((await failed.frame()).includes('Needs you'));
  await failed.destroy();
});

test('the timeline draws each job as long as its stages took, then what is to come', () => {
  const now = Date.now();
  const timeline = timelineOf([job(), job({ id: 'done', stage: 'merged', stages: [{ stage: 'build', startedAt: new Date(now - 3_600_000).toISOString(), endedAt: new Date(now - 1_800_000).toISOString() }], endedAt: new Date(now - 1_800_000).toISOString() })], now, 60);
  const [running, done] = timeline.rows;
  assert.ok(running && done);
  assert.equal(running.track.length, 60);
  assert.match(running.track, /[█▓]/);
  assert.match(running.track, /░/);
  assert.match(running.words, /so far/);
  assert.equal(done.stage, 'Merged');
  assert.match(timeline.axis, /ago.*now/);
  assert.equal(timelineOf([], now, 5).rows.length, 0);
});

test('the timeline screen lists the jobs and opens one', async () => {
  const view = await open('timeline');
  assert.ok((await view.frame()).includes('Running job'));
  await view.press('down', 'return');
  assert.ok(!(await view.frame()).includes('still to come'));
  await view.destroy();
  const none = await open('timeline', state({ jobs: [], settings: settings({ gantt: true }) }));
  assert.ok((await none.frame()).includes('No jobs in the last day.'));
  assert.doesNotMatch(await none.frame(), /ago|now/);
  await none.press('escape');
  await none.destroy();
});

test('a list that cannot be read does not stop the others from running', async () => {
  const work = (_project: string, source: 'plan' | 'todo' | 'issue') => (source === 'issue' ? { error: 'No GitHub' } : items(source));
  const view = await open('queue', state(), { 'get-factory-work-items': work });
  await view.press('return');
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'enqueue', keys: ['todo:t1'], level: 'pr' }]);
  await view.destroy();
});
