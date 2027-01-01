// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory view's first screen: the run bar, the report, what waits for the user, the board and their keys.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/factory/index';
import { job, settings, state } from '../../support/factory-data';
import { show } from '../../support/work';

const TARGET = { projectId: 'p1' };
const PROJECTS = { projects: [{ id: 'p1', name: 'Demo' }] };
const open = (factory: unknown = state(), more: Parameters<typeof show>[2] = {}, target: Parameters<typeof show>[1] = TARGET) => show(VIEWS, target, { 'get-factory-state': factory, 'factory-action': { ok: true }, 'get-project-tree': PROJECTS, ...more }, { height: 60 });

const actions = (view: Awaited<ReturnType<typeof open>>): unknown[] => view.link.callsOf('factory-action').map(([, action]) => action);

test('it shows how the factory is, what waits for the user and the board', async () => {
  const report = { since: '2026-12-01T00:00:00Z', merged: [{ jobId: 'm', title: 'Merged one' }], prReady: [], needsYou: [], stopped: [{ jobId: 's', title: 'Stopped one', why: 'budget' }], decided: [], measures: { jobs: 2, rounds: 1, interventions: 0 } };
  const view = await open(state({ report, level: 'merge', paused: true, providerPause: { codex: { reason: 'login' } }, settings: settings({ autonomy: 'pr' }) }));
  const frame = await view.frame();
  for (const words of ['Running job', 'Needs you', 'Which file?', 'PR #4', 'While you were away', 'Merged one', 'Stopped one: budget', 'Codex paused: login', 'Autonomy:']) assert.ok(frame.includes(words), words);
  await view.press('o', 'h');
  assert.deepEqual(actions(view), [{ op: 'seen' }, { op: 'autonomy', to: 'pr' }]);
  await view.destroy();
});

test('a factory with no job says there is none, and finished jobs are cut until z', async () => {
  const none = await open(state({ jobs: [] }));
  assert.ok((await none.frame()).includes('No jobs'));
  await none.destroy();
  const done = Array.from({ length: 12 }, (_, at) => job({ id: `d${at}`, title: `Done ${at}`, stage: 'merged' }));
  const view = await open(state({ jobs: done }));
  assert.ok((await view.frame()).includes('2 more finished jobs: press z'));
  await view.press('z');
  assert.ok(!(await view.frame()).includes('more finished jobs'));
  await view.destroy();
});

test('p pauses and resumes, x stops all after a yes, e turns the factory off', async () => {
  const view = await open();
  await view.press('p', 'x');
  await view.answer(false);
  await view.press('x');
  await view.answer(true);
  await view.press('e');
  await view.answer(false);
  await view.press('e');
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'pause', on: true }, { op: 'stop-all' }, { op: 'revoke', what: 'enable' }]);
  view.link.answer('get-factory-state', state({ paused: true }));
  await view.run(() => view.link.emit('factory-changed', 'p1'));
  await view.press('p');
  assert.deepEqual(actions(view).at(-1), { op: 'pause', on: false });
  await view.destroy();
});

test('l changes the level of autonomy, asking what it takes', async () => {
  const view = await open();
  await view.press('l');
  await view.answer(null);
  await view.press('l');
  await view.answer('assisted');
  await view.press('l');
  await view.answer('pr');
  assert.match(view.asked(), /L2 .* — Demo/);
  await view.answer(false);
  await view.press('l');
  await view.answer('pr');
  await view.answer(true);
  assert.deepEqual(view.offered(), ['apply', 'run']);
  await view.answer(null);
  await view.press('l');
  await view.answer('pr');
  await view.answer(true);
  await view.answer('run');
  assert.deepEqual(actions(view), [{ op: 'autonomy', from: 'assisted', to: 'pr', runNow: true }]);
  await view.press('l');
  await view.answer('merge');
  await view.answer(true);
  await view.answer('Wrong');
  await view.press('l');
  await view.answer('merge');
  await view.answer(true);
  await view.answer(null);
  await view.press('l');
  await view.answer('merge');
  await view.answer(true);
  await view.answer('Demo');
  await view.answer('apply');
  assert.deepEqual(actions(view).at(-1), { op: 'autonomy', from: 'assisted', to: 'merge', typed: 'Demo' });
  await view.press('l');
  await view.answer('manual');
  await view.answer(true);
  assert.deepEqual(actions(view).at(-1), { op: 'autonomy', from: 'assisted', to: 'manual' });
  await view.destroy();
});

test('q asks the factory, and runs what it proposes only after a yes', async () => {
  const view = await open(state(), { 'ask-factory': { answer: 'Two jobs run.', proposal: null } });
  await view.press('q');
  await view.answer('  ');
  await view.press('q');
  await view.answer('how is it');
  assert.match(view.asked(), /Two jobs run/);
  await view.answer(true);
  view.link.answer('ask-factory', { answer: 'I can pause.', proposal: { label: 'Pause', description: 'Pause the factory', action: { op: 'pause', on: true } } });
  await view.press('q');
  await view.answer('pause it');
  assert.match(view.asked(), /Pause the factory/);
  await view.answer(false);
  await view.press('q');
  await view.answer('pause it');
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'pause', on: true }]);
  view.link.answer('ask-factory', { answer: 'Odd.', proposal: { label: 'x', description: 'Nothing to run', action: 'x' } });
  await view.press('q');
  await view.answer('odd');
  assert.equal(actions(view).length, 1);
  await view.destroy();
});

test('the keys of the screens open them, escape goes back', async () => {
  const view = await open(state(), { 'get-factory-work-items': [] });
  for (const [key, words] of [
    ['r', 'Run the queue'],
    ['1', 'Run one item'],
    ['t', 'still to come'],
    ['s', 'Default folder'],
  ] as const) {
    await view.press(key);
    assert.ok((await view.frame()).includes(words), words);
    await view.press('escape');
  }
  // What waits for an answer is where the cursor starts, and opens on the box it is written in.
  await view.press('return');
  assert.ok((await view.frame()).includes('Your answer · Asking job'));
  await view.press('escape', 'escape');
  await view.press('home');
  assert.match(await view.frame(), /Needs you[\s\S]*› ! Asking job/);
  await view.destroy();
});

test('a job opened from its column shows its page, with no box over it', async () => {
  const view = await open(state({ jobs: [job({ id: 'only', title: 'Only job', stage: 'build' })] }));
  await view.press('return');
  const frame = await view.frame();
  assert.ok(frame.includes('Only job') && frame.includes('Stage'));
  await view.destroy();
});

test('a factory that is off says what it does, and return asks for the consent', async () => {
  const view = await open(state({ enabled: false }));
  assert.ok((await view.frame()).includes('Software factory'));
  await view.press('return');
  await view.answer(false);
  await view.press('return');
  assert.match(view.asked(), /Turn on the factory/);
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'consent', what: 'enable' }]);
  await view.destroy();
});

test('a reduced state says to update, and a refusal is shown', async () => {
  const reduced = await open({ ...state(), settings: undefined });
  assert.ok((await reduced.frame()).includes('does not offer the full Factory tab'));
  await reduced.destroy();
  const refused = await open({ error: 'No such project' });
  assert.ok((await refused.frame()).includes('No such project'));
  await refused.destroy();
});

test('titles, questions and what happened meanwhile are drawn without control characters', async () => {
  const red = (words: string): string => `${String.fromCharCode(27)}[31m${words}`;
  const report = { since: '2026-12-01T00:00:00Z', merged: [{ jobId: 'm', title: red('Merged one') }], prReady: [], needsYou: [], stopped: [], decided: [], measures: { jobs: 1, rounds: 1, interventions: 0 } };
  const view = await open(state({ report, jobs: [job({ id: 'a', title: red('Asking'), stage: 'needs-info', question: red('Which one?') })] }));
  const frame = await view.frame();
  for (const words of ['Merged one', 'Asking', 'Which one?']) assert.ok(frame.includes(words), words);
  assert.ok(!frame.includes('[31m'));
  await view.destroy();
});
