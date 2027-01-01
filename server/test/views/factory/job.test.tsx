// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screen of a job: what it asks, its facts and runs, its files, its spec, its pull request, its live log and what
// the user can do to it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/factory/index';
import { say } from '../../../src/views/factory/job-screen';
import { JOBS, job, state } from '../../support/factory-data';
import { createFakeLink } from '../../support/fake-link';
import { show } from '../../support/work';
import { fakeDialogs } from '../fixtures';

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

test('a job that asks opens on its box: escape keeps the words, and nothing is sent without them', async () => {
  const view = await open('asks');
  const first = await view.frame();
  assert.ok(first.includes('Your answer · Asking job') && first.includes('Which file?'));
  await view.press('ctrl+s');
  assert.deepEqual(actions(view), []);
  await view.type('the first');
  await view.press('escape');
  assert.ok((await view.frame()).includes('Which file?'));
  await view.press('a');
  assert.ok((await view.frame()).includes('the first'));
  await view.press('pagedown', 'pageup', 'ctrl+s');
  assert.deepEqual(actions(view), [{ op: 'job', jobId: 'asks', action: { op: 'answer', text: 'the first' }, stage: 'needs-info' }]);
  await view.press('d');
  assert.ok((await view.frame()).includes('Why reject it? · Asking job'));
  await view.type('not wanted');
  await view.press('ctrl+s');
  assert.deepEqual(actions(view).at(-1), { op: 'job', jobId: 'asks', action: { op: 'reject', reason: 'not wanted' }, stage: 'needs-info' });
  await view.destroy();
});

test('what the computer refuses is said with the words still there', async () => {
  let refuse = true;
  const view = await open('asks', { 'factory-action': () => (refuse ? { error: 'The job moved on' } : { ok: true }) });
  await view.type('the first file');
  await view.press('ctrl+s');
  const frame = await view.frame();
  assert.ok(frame.includes('The job moved on') && frame.includes('the first file'));
  refuse = false;
  await view.press('ctrl+s');
  assert.equal(actions(view).length, 2);
  assert.ok(!(await view.frame()).includes('Your answer'));
  await view.destroy();
});

test('a job with no words of its own asks with its box alone', async () => {
  const view = await open('mute', { 'get-factory-state': state({ jobs: [job({ id: 'mute', title: 'Quiet job', stage: 'needs-info' })] }) });
  assert.ok((await view.frame()).includes('Your answer · Quiet job'));
  await view.destroy();
});

test('a spec that waits is shown, approved with a key and Enter, and changed under it', async () => {
  const view = await open('spec');
  assert.ok((await view.frame()).includes('The spec'));
  await view.press('y');
  assert.deepEqual(actions(view), []);
  await view.press('return');
  await view.press('c');
  const box = await view.frame();
  assert.ok(box.includes('What should change in the spec?') && box.includes('The spec') && box.includes('you approve it before the build starts'));
  await view.type('smaller');
  await view.press('ctrl+s');
  assert.deepEqual(actions(view), [
    { op: 'job', jobId: 'spec', action: { op: 'approve-spec' }, stage: 'needs-human' },
    { op: 'job', jobId: 'spec', action: { op: 'feedback', text: 'smaller' }, stage: 'needs-human' },
  ]);
  await view.press('s');
  assert.ok((await view.frame()).includes('Spec job'));
  await view.press('s', 'v');
  await view.answer('round-1/build.log');
  assert.ok((await view.frame()).includes('a log line'));
  // Escape closes the file, then the spec, then the job.
  await view.press('escape');
  assert.ok((await view.frame()).includes('The spec'));
  await view.press('escape');
  const facts = await view.frame();
  assert.ok(facts.includes('Stage') && !facts.includes('The spec'));
  await view.press('escape');
  assert.ok((await view.frame()).includes('Needs you'));
  await view.destroy();
});

test('a spec that is not there is said', async () => {
  const view = await open('spec', { 'read-factory-job-file': { names: [], text: null } });
  assert.ok((await view.frame()).includes('The spec is not there.'));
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
  await local.type('again');
  await local.press('ctrl+s');
  assert.deepEqual(actions(local), [{ op: 'job', jobId: 'local', action: { op: 'feedback', text: 'again' }, stage: 'pr-ready' }]);
  await local.destroy();
  const rejected = await open('gone');
  assert.ok((await rejected.frame()).includes('Rejected: Not wanted'));
  await rejected.destroy();
});

test('the pull request of a job is a link, opens in its page and is copied', async () => {
  const view = await open('ready');
  assert.ok((await view.frame()).includes('https://example.invalid/pr/4'));
  await view.press('l');
  assert.match(view.noticed(), /clipboard|cannot copy/);
  await view.press('p');
  assert.deepEqual(view.place(), { viewId: 'github.pulls', target: { projectId: 'p1', focusOn: { number: '4' } } });
  await view.destroy();
  const bare = await open('pr', { 'get-factory-state': state({ jobs: [...JOBS, job({ id: 'pr', stage: 'pr-ready', prNumber: 7, folder: '/p' })] }) });
  assert.ok(!bare.hints().some((hint) => hint.keys === 'l'));
  await bare.press('p');
  assert.deepEqual(bare.place(), { viewId: 'github.pulls', target: { projectId: 'p1', folder: '/p', focusOn: { number: '7' } } });
  await bare.destroy();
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

test('from another screen the words are asked in a dialog, again with why where the computer refuses them', async () => {
  let calls = 0;
  const link = createFakeLink({ 'factory-action': () => ((calls += 1) === 1 ? { error: 'The job moved on' } : { ok: true }) });
  const dialogs = fakeDialogs('smaller', 'much smaller', '  ', null);
  const asked = { projectId: 'p1', job: job({ id: 'spec', stage: 'needs-human' }) };
  await say({ link, dialogs }, asked, 'changes');
  const [, again] = dialogs.asked;
  assert.match(JSON.stringify(again?.asked), /The job moved on — .*"initial":"smaller"/);
  await say({ link, dialogs }, asked, 'reject');
  await say({ link, dialogs }, asked, 'reject');
  assert.equal(link.callsOf('factory-action').length, 2);
});

const ESC = String.fromCharCode(27);

test('a spec that was approved leaves the screen to the job', async () => {
  const view = await open('spec');
  assert.ok((await view.frame()).includes('The spec'));
  view.link.answer('get-factory-state', state({ jobs: [job({ id: 'spec', title: 'Spec job', stage: 'build' })] }));
  await view.run(() => view.link.emit('factory-changed', 'p1'));
  const frame = await view.frame();
  assert.ok(frame.includes('Stage') && !frame.includes('The spec'));
  await view.destroy();
});

test('words go without the blanks around them, and blanks alone are not words', async () => {
  const view = await open('asks');
  await view.type('   ');
  await view.press('ctrl+s');
  assert.deepEqual(actions(view), []);
  await view.type('this one   ');
  await view.press('ctrl+s');
  assert.deepEqual(actions(view), [{ op: 'job', jobId: 'asks', action: { op: 'answer', text: 'this one' }, stage: 'needs-info' }]);
  await view.destroy();
});

test('words still on their way are said, and what is refused after the box was left is not lost', async () => {
  const held: ((value: unknown) => void)[] = [];
  const view = await open('asks', { 'factory-action': () => new Promise((resolve) => held.push(resolve)) });
  await view.type('wait for it');
  await view.press('ctrl+s', 'ctrl+s');
  assert.ok((await view.frame()).includes('Sending…'));
  assert.equal(actions(view).length, 1);
  await view.press('escape');
  await view.run(() => held.shift()?.({ error: 'The job moved on' }));
  assert.equal(view.noticed(), 'The job moved on — your words are kept');
  await view.press('a');
  assert.ok((await view.frame()).includes('wait for it'));
  // Taken after the box was left: the box opened since stays.
  await view.press('ctrl+s', 'escape', 'd');
  await view.run(() => held.shift()?.({ ok: true }));
  assert.ok((await view.frame()).includes('Why reject it?'));
  await view.destroy();
});

test('a spec and the facts of a job are drawn without their control characters', async () => {
  const jobs = [job({ id: 'spec', title: `Red ${ESC}[31mtitle`, stage: 'needs-human', humanReason: 'spec-review' })];
  const view = await open('spec', { 'get-factory-state': state({ jobs }), 'read-factory-job-file': { names: [], text: `# A ${ESC}[32mgreen spec` } });
  assert.ok((await view.frame()).includes('A green spec'));
  await view.press('s');
  assert.ok((await view.frame()).includes('Red title'));
  await view.destroy();
});

test('a job asked for that moved on, or is gone, says so in the desktop’s words', async () => {
  const asked = async (focusOn: Record<string, string>): Promise<string> => {
    const view = await show(VIEWS, { projectId: 'p1', focusOn }, { 'get-factory-state': state(), 'read-factory-job-file': FILES });
    const said = view.noticed();
    await view.destroy();
    return said;
  };
  assert.equal(await asked({ jobId: 'running', at: 'answer' }), 'This question is no longer open: it was answered, or the job went on.');
  assert.equal(await asked({ jobId: 'broken', at: 'spec' }), 'This spec no longer waits for your approval.');
  assert.equal(await asked({ jobId: 'nope' }), 'This job is no longer there.');
  assert.equal(await asked({ jobId: 'asks', at: 'answer' }), '');
});
