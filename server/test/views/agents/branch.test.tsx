// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed: the report by repository, the message drafted into the session, and the proof that a new test
// failed before, which runs only the command the user read and said yes to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pressKey } from '../../support/keys';
import { answer, notice, titleOfDialog } from '../screen';
import { at, wait } from '../support/pick';
import { engine, open, project, store, type Computer } from './fixtures';

const report = (over: Record<string, unknown> = {}) => ({
  base: { ref: 'origin/main', commit: 'abc1234' },
  risks: [
    { text: 'Changes a workflow', files: Array.from({ length: 10 }, (_, at) => `ci${at}.yml`) },
    { text: 'Changes the dependencies', files: ['package.json'] },
  ],
  weakened: [{ file: 'a.test.js', kind: 'asserts', what: 'removed 4 asserts' }],
  removedTests: ['b.test.js'],
  testFiles: ['a.test.js'],
  isPartial: true,
  repository: '/work/fernwood',
  repositories: ['/work/fernwood', '/work/fernwood/api'],
  ...over,
});

const session = { sessionId: 's1', projectPath: '/work/fernwood', projectId: 'p1', name: 'Fix', runtime: 'claude' };
const lists = (runtime = 'claude') => store([project()], [{ folder: 'f', projectPath: '/work/fernwood', sessions: [{ ...session, runtime }] }]);

async function view(answers: Record<string, unknown> = {}, computer: Computer = {}, missing: 'get-branch-report'[] = []) {
  const link = engine(computer, { ...lists(), 'get-session-states': [{ sessionId: 's1' }], 'get-branch-report': report(), ...answers }, { missing });
  const screen = await open('agents.branch', { sessionId: 's1' }, link);
  return { link, screen };
}

test('the report names the risky files and the weaker tests, of the repository picked', async () => {
  const { screen, link } = await view();
  const frame = await screen.frame();
  assert.match(frame, /3 things to look at[\s\S]*Repository: \/work\/fernwood/);
  assert.match(frame, /Compared with origin\/main \(abc1234\)[\s\S]*too large/);
  assert.match(frame, /Changes a workflow[\s\S]*ci7\.yml[\s\S]*and 2 more/);
  assert.ok(!frame.includes('ci8.yml'));
  assert.match(frame, /Weaker checks[\s\S]*In a\.test\.js you removed 4 asserts[\s\S]*You deleted the test file b\.test\.js/);
  await screen.press('o');
  assert.equal(titleOfDialog(screen), 'Repository');
  await answer(screen, null);
  assert.equal(link.callsOf('get-branch-report').length, 1);
  link.answer('get-branch-report', report({ repository: '/work/fernwood/api', risks: [], weakened: [], removedTests: [], testFiles: [], isPartial: false }));
  await screen.press('o');
  await answer(screen, '/work/fernwood/api');
  assert.deepEqual(link.callsOf('get-branch-report').at(-1), ['s1', '/work/fernwood/api']);
  assert.match(await screen.frame(), /Nothing to look at on this branch\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'put in the prompt' || hint.label === 'check the test failed before'));
});

test('the message about the weaker tests goes into the prompt, not sent, or to the clipboard', async () => {
  const { screen, link } = await view({}, { 'draft-branch-findings': { ok: true, text: 'x' } });
  await screen.press('p');
  assert.deepEqual(link.callsOf('draft-branch-findings'), [['s1', 'type', '/work/fernwood']]);
  assert.match(await screen.frame(), /It is in the prompt, not sent\./);
  assert.equal(link.callsOf('terminal-input').length, 0);
  await screen.press('y');
  assert.match(notice(screen) ?? '', /clipboard|copy/);
});

test('a session that ended takes no draft, and OpenCode gets the message from the clipboard alone', async () => {
  const gone = await view({ 'get-session-states': [] });
  await gone.screen.press('p');
  assert.equal(notice(gone.screen), 'Not sent: the session is not running.');
  assert.ok(!(await gone.screen.frame()).includes('It is in the prompt'));
  const other = await view(lists('opencode'));
  assert.ok(!other.screen.hints().some((hint) => hint.label === 'put in the prompt'));
  assert.ok(other.screen.hints().some((hint) => hint.label === 'copy the message'));
});

const plan = { commands: ['npm test -- a.test.js', 'npm test'], tests: ['a.test.js'], base: 'origin/main (abc1234)' };

/** The command's end was looked for: the yes is taken from then on. */
const read = (screen: Awaited<ReturnType<typeof view>>['screen']): Promise<void> => screen.run(() => wait(150));

const offers = (screen: Awaited<ReturnType<typeof view>>['screen'], label: string): boolean => screen.hints().some((hint) => hint.label === label);

test('the proof runs the command that was read, whole, after a yes, and shows what came of it', async () => {
  const result = { outcome: 'failed-before', reason: 'It failed on the old code.', output: 'running 10%\rrunning 100%\n\u001b[31m1 failing\u001b[0m' };
  const { screen, link } = await view({ 'prepare-red-proof': plan, 'run-red-proof': result });
  await screen.press('t');
  assert.match(await screen.frame(), /Check that the test failed before[\s\S]*origin\/main[\s\S]*npm test -- a\.test\.js/);
  assert.ok(!offers(screen, 'check the test failed before'), 'the keys of the report wait');
  await screen.press('o');
  assert.equal(titleOfDialog(screen), 'Command');
  await answer(screen, 'npm test');
  await read(screen);
  assert.equal(link.callsOf('run-red-proof').length, 0);
  await screen.press('right', 'return');
  assert.deepEqual(link.callsOf('run-red-proof'), [['s1', 'npm test', '/work/fernwood']]);
  const frame = await screen.frame();
  assert.match(frame, /Failed before: the test proves something\.[\s\S]*It failed on the old code\.[\s\S]*1 failing/);
  assert.ok(!frame.includes('[31m'));
  // A program's progress line is what a terminal would leave of it.
  assert.ok(frame.includes('running 100%') && !frame.includes('running 10%'));
});

test('an arrow sent with its Enter in one go runs nothing', async () => {
  const { screen, link } = await view({ 'prepare-red-proof': plan });
  await screen.press('t');
  await read(screen);
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'left');
    pressKey(screen.setup.mockInput, 'return');
  });
  assert.equal(link.callsOf('run-red-proof').length, 0);
  assert.match(await screen.frame(), /\[› No ‹]/);
  // Moved to and then back, by a second press of the same key.
  await screen.press('left');
  assert.match(await screen.frame(), /Run this command\? Enter allows it/);
  await screen.press('left', 'return');
  assert.equal(link.callsOf('run-red-proof').length, 0);
});

test('a command longer than the screen is read to its end before it can run', async () => {
  const files = Array.from({ length: 300 }, (_, at) => `test/some/long/folder/case-${at}.test.js`);
  const long = `npm test -- ${files.join(' ')}`;
  const { screen, link } = await view({ 'prepare-red-proof': { ...plan, commands: [long] }, 'run-red-proof': { outcome: 'cannot-check', reason: 'x', output: '' } });
  await screen.press('t');
  await read(screen);
  assert.match(await screen.frame(), /There is more below: scroll to the end\./);
  assert.ok(!offers(screen, 'other command'));
  await screen.press('right', 'return');
  assert.match(notice(screen) ?? '', /Read to the end first/);
  assert.equal(link.callsOf('run-red-proof').length, 0);
  await screen.press('end');
  await read(screen);
  // The first Enter only prepares it.
  await screen.press('return');
  assert.equal(link.callsOf('run-red-proof').length, 0);
  assert.match(await screen.frame(), /Run this command\? Enter allows it/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('run-red-proof'), [['s1', long, '/work/fernwood']]);
});

test('leaving the command runs nothing, and what cannot be shown whole is not offered', async () => {
  const { screen, link } = await view({ 'prepare-red-proof': plan });
  await screen.press('t', 'o');
  await answer(screen, null);
  await read(screen);
  // It starts on No.
  await screen.press('return');
  assert.ok(offers(screen, 'check the test failed before'));
  await screen.press('t', 'escape');
  assert.ok(offers(screen, 'check the test failed before'));
  link.answer('prepare-red-proof', { ...plan, commands: ['rm -rf x\recho'] });
  await screen.press('t');
  assert.match(notice(screen) ?? '', /cannot be shown here/);
  link.answer('prepare-red-proof', { error: 'No test command.' });
  await screen.press('t');
  assert.equal(notice(screen), 'No test command.');
  assert.equal(link.callsOf('run-red-proof').length, 0);
});

test('a run can be stopped, and leaving the screen stops it', async () => {
  const pending: ((value: unknown) => void)[] = [];
  const slow = () => new Promise((resolve) => pending.push(resolve));
  const { screen, link } = await view({ 'prepare-red-proof': { ...plan, commands: ['npm test'] }, 'run-red-proof': slow, 'cancel-red-proof': { ok: true } });
  const run = async (): Promise<void> => {
    await screen.press('t');
    await read(screen);
    await screen.press('right', 'return');
  };
  await run();
  assert.match(await screen.frame(), /Running the tests…/);
  await screen.press('s');
  assert.equal(link.callsOf('cancel-red-proof').length, 1);
  await screen.run(() => at(pending, 0)({ outcome: 'cannot-check', reason: 'Stopped.', output: '' }));
  assert.match(await screen.frame(), /Cannot check\.[\s\S]*Stopped\./);
  await run();
  // The screen is gone: a stop the computer refuses has nobody to be told.
  link.answer('cancel-red-proof', () => Promise.reject(new Error('gone')));
  await screen.destroy();
  assert.equal(link.callsOf('cancel-red-proof').length, 2);
});

test('a session of one repository has no other to pick', async () => {
  const { screen } = await view({ 'get-branch-report': report({ repositories: ['/work/fernwood'] }) });
  assert.ok(!screen.hints().some((hint) => hint.label === 'repository'));
});

test('a turn that ends reads the same repository again, which may no longer be the one with the most to say', async () => {
  const { screen, link } = await view();
  await screen.run(() => link.emit('cli-busy-state', 's1', false));
  assert.deepEqual(link.callsOf('get-branch-report'), [
    ['s1', null],
    ['s1', '/work/fernwood'],
  ]);
});

test('an engine with no checks says so, a refusal is shown, and escape goes back', async () => {
  const old = await view({}, {}, ['get-branch-report']);
  assert.match(await old.screen.frame(), /This computer has no branch checks\./);
  const refused = await view({ 'get-branch-report': { error: 'Not a git repository.' } });
  assert.match(await refused.screen.frame(), /Not a git repository\./);
  await refused.screen.press('escape');
  assert.equal(refused.screen.place().viewId, 'agents.branch');
});

test('the changes are one key away when the project of the session has the repository', async () => {
  const own = { ...project({ folders: [{ path: '/work/fernwood/api', mode: 'in-place' }] }), sessions: [session] };
  for (const repository of ['/work/fernwood', '/work/fernwood/api']) {
    const { screen } = await view({ ...store([own]), 'get-branch-report': report({ repository }) });
    await screen.press('c');
    assert.deepEqual(screen.place(), { viewId: 'git.changes', target: { projectId: 'p1', folder: repository } });
    await screen.destroy();
  }
  const elsewhere = await view({ ...store([own]), 'get-branch-report': report({ repository: '/work/other' }) });
  assert.ok(!elsewhere.screen.hints().some((hint) => hint.label === 'see the changes'));
  await elsewhere.screen.destroy();
  // A session that no project has: neither by its rows nor by its folder.
  const none = await view({ ...store([project({ root: '/work/elsewhere' })]) });
  assert.ok(!none.screen.hints().some((hint) => hint.label === 'see the changes'));
  await none.screen.destroy();
});
