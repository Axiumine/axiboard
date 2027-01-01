// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screen of a job: what it asks, its facts and runs, its files, its live log and what the user can do to it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/factory/index';
import { state } from '../../support/factory-data';
import { show } from '../../support/work';

const FILES = (_project: string, _job: string, name: string) => {
  if (name === '') return { names: ['spec.md', 'round-1/build.log', 'cut.log', 'gone.log'], text: null };
  if (name === 'gone.log') return { names: [], text: null };
  if (name === 'cut.log') return { names: [], text: 'the end', truncated: true };
  return { names: [], text: name.endsWith('.md') ? '# The spec' : 'a log line' };
};

const open = (jobId: string, more: Parameters<typeof show>[2] = {}) => show(VIEWS, { projectId: 'p1', focusOn: { jobId } }, { 'get-factory-state': state(), 'factory-action': { ok: true }, 'read-factory-job-file': FILES, ...more }, { height: 60 });

const actions = (view: Awaited<ReturnType<typeof open>>): unknown[] => view.link.callsOf('factory-action').map(([, action]) => action);

test('a job that runs shows its facts, its runs and its live log, and can be stopped', async () => {
  const view = await open('running');
  await view.settle();
  const frame = await view.frame();
  for (const words of ['Running job', 'Runs', 'intake', 'opus', 'Live log']) assert.ok(frame.includes(words), words);
  await view.press('x');
  await view.answer(false);
  await view.press('x');
  await view.answer(true);
  assert.deepEqual(actions(view), [{ op: 'job', jobId: 'running', action: { op: 'stop' }, stage: 'build' }]);
  await view.press('o');
  assert.deepEqual(view.place(), { viewId: 'sessions.chat', target: { projectId: 'p1', sessionId: 's1' } });
  await view.destroy();
});

test('a question is answered with words, and nothing is sent without them', async () => {
  const view = await open('asks');
  assert.ok((await view.frame()).includes('Which file?'));
  await view.press('a');
  await view.answer('  ');
  await view.press('a');
  await view.answer(null);
  await view.press('a');
  await view.answer('the first');
  assert.deepEqual(actions(view), [{ op: 'job', jobId: 'asks', action: { op: 'answer', text: 'the first' }, stage: 'needs-info' }]);
  await view.press('d');
  await view.answer('not wanted');
  assert.deepEqual(actions(view).at(-1), { op: 'job', jobId: 'asks', action: { op: 'reject', reason: 'not wanted' }, stage: 'needs-info' });
  await view.destroy();
});

test('a spec is approved or changed', async () => {
  const view = await open('spec');
  await view.press('y');
  assert.deepEqual(actions(view), []);
  await view.press('return');
  await view.press('c');
  await view.answer('smaller');
  assert.deepEqual(actions(view), [
    { op: 'job', jobId: 'spec', action: { op: 'approve-spec' }, stage: 'needs-human' },
    { op: 'job', jobId: 'spec', action: { op: 'feedback', text: 'smaller' }, stage: 'needs-human' },
  ]);
  await view.destroy();
});

test('a job that failed is tried again, one with a branch says how to merge it', async () => {
  const view = await open('broken');
  await view.press('r');
  assert.deepEqual(actions(view), []);
  await view.press('return');
  assert.deepEqual(actions(view), [{ op: 'job', jobId: 'broken', action: { op: 'retry' }, stage: 'needs-human' }]);
  await view.destroy();
  const local = await open('local');
  const frame = await local.frame();
  assert.ok(frame.includes('job/local'));
  assert.ok(frame.includes('Built on Codex'));
  await local.press('f');
  await local.answer('again');
  await local.destroy();
  const rejected = await open('gone');
  assert.ok((await rejected.frame()).includes('Rejected: Not wanted'));
  await rejected.destroy();
});

test('v reads a file of the job, escape closes it and then the job', async () => {
  const view = await open('ready');
  await view.press('v');
  await view.answer(null);
  await view.press('v');
  await view.answer('spec.md');
  assert.ok((await view.frame()).includes('The spec'));
  await view.press('escape', 'v');
  await view.answer('round-1/build.log');
  assert.ok((await view.frame()).includes('a log line'));
  await view.press('v');
  await view.answer('cut.log');
  assert.ok((await view.frame()).includes('the end'));
  await view.press('v');
  await view.answer('gone.log');
  assert.ok((await view.frame()).includes('gone.log'));
  await view.press('escape', 'escape');
  assert.ok((await view.frame()).includes('Needs you'));
  await view.destroy();
});

test('files that are not there, or cannot be read, are said', async () => {
  const none = await open('ready', { 'read-factory-job-file': { names: [], text: null } });
  await none.press('v');
  assert.equal(none.noticed(), 'No files yet.');
  await none.destroy();
  const refused = await open('running', { 'read-factory-job-file': () => Promise.reject(new Error('gone')) });
  await refused.press('v');
  assert.equal(refused.noticed(), 'gone');
  await refused.destroy();
});

test('words the engine refuses are asked again, still there', async () => {
  let refuse = true;
  const view = await open('asks', { 'factory-action': () => (refuse ? { error: 'The job moved on' } : { ok: true }) });
  await view.press('a');
  await view.answer('the first file');
  assert.match(view.asked(), /The job moved on/);
  const [again] = view.hosts.dialogs.asked.get();
  assert.ok(again?.kind === 'prompt');
  assert.equal(again.initial, 'the first file');
  refuse = false;
  await view.answer('the first file, please');
  assert.equal(actions(view).length, 2);
  assert.equal(view.asked(), '');
  await view.destroy();
});
