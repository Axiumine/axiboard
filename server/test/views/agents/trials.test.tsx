// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of an agent: its cases and their form, the run with its yes and its no, the calibration of a reviewer, and
// work turned down that becomes a case.
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { saveAsTrial } from '../../../src/views/agents/save-as-trial';
import { calibrationWords, runWords, trialDetail, trialItems, trialRow } from '../../../src/views/agents/trial-rows';
import { VIEWS } from '../../../src/views/agents/index';
import { assertInOrder } from '../../support/in-order';
import { answer, notice, pause, titleOfDialog } from '../screen';
import { at, viewIn } from '../support/pick';
import { renderView } from '../support/screens';
import { agent, engine, project, row, store, type Computer } from './fixtures';

const one = {
  id: 'c1',
  profileId: 'a1',
  createdAt: 'x',
  name: 'Cart',
  request: 'Fix the cart',
  projectId: 'p1',
  folder: '/work/fernwood',
  commit: 'abcdef1234',
  expectations: [
    { kind: 'command' as const, command: 'npm test', minutes: 5 },
    { kind: 'present' as const, text: 'done', file: 'a.ts' },
    { kind: 'absent' as const, text: 'TODO', file: '' },
    { kind: 'review' as const, criteria: 'Clean', reviewerId: 'a2' },
    { kind: 'review' as const, criteria: 'Safe', reviewerId: '' },
  ],
};
const result = (version: 'before' | 'after', pass: boolean) => ({ caseId: 'c1', caseName: 'Cart', version, pass, checks: [{ text: 'npm test', pass, detail: pass ? 'ok' : 'fetched 10%\rexit 1' }] });
const run = { id: 'r', profileId: 'a1', state: 'done' as const, against: 'previous' as const, revision: 3, proposalAt: '', labels: ['v2', 'v3'] as [string, string], cases: 1, done: 2, total: 2, error: '', startedAt: 'x', decided: '' as const, results: [result('before', false), result('after', true)] };
const planted = { commit: 'aaaa', subject: 'Add a flag', planted: { file: 'b.ts', line: 3, what: 'off by one' }, verdict: 'issues' as const, found: true, note: 'Found it' };
const clean = { commit: 'bbbb', subject: 'Rename', planted: null, verdict: 'pass' as const, found: false, note: '' };
const calibration = { id: 'k', profileId: 'a1', state: 'done' as const, projectId: 'p1', folder: '/work/fernwood', done: 2, total: 2, error: '', startedAt: 'x', rows: [planted, clean] };
const trials = (over: object = {}) => ({ cases: [one], proposal: null, run, calibration, busyWith: null, ...over });
const empty = trials({ cases: [], run: null, calibration: null });
const plan = { cli: 'claude', model: '', sessions: 2, questions: 0, judges: [], commands: ['npm test'], labels: ['v2', 'v3'] };

const computer = (over: Computer = {}): Computer => ({
  'get-agent-profile': agent(),
  'get-agent-profiles': [row(), row({ id: 'a2', name: 'Tester' }), row({ id: 'a3', name: 'Old', status: 'archived' })],
  'get-agent-actions': [],
  'get-agent-sessions': { rows: [], total: 0 },
  'get-agent-trials': trials(),
  'get-agent-trial-folders': ['/work/fernwood', '/work/fernwood/api'],
  'save-agent-trial': { ok: true },
  'remove-agent-trial': { ok: true },
  'plan-agent-trials': plan,
  'start-agent-trials': { ok: true },
  'stop-agent-trials': { ok: true },
  'decide-agent-trials': { ok: true },
  'plan-agent-calibration': { cli: 'claude', model: '', questions: 10 },
  'start-agent-calibration': { ok: true },
  ...over,
});

/** `tab` '' opens the page on its overview. */
async function page(over: Computer = {}, tab = 'trials') {
  const link = engine(computer(over), store([project(), project({ id: 'p9', status: 'done', name: 'Old' })]));
  const screen = await renderView(viewIn(VIEWS, 'agents.page'), { focusOn: { id: 'a1', tab } }, link, { width: 140, height: 90 });
  return { link, screen };
}

test('the cases, the comparison, the last run and the calibration are shown', async () => {
  const { screen } = await page();
  assertInOrder(
    await screen.frame(),
    'Compare two versions · today’s instructions and the ones before',
    'Done · from 0/1 to 1/1 (v2 passed 0, v3 passed 1)',
    'Calibrate as a reviewer · Found 1 of 1 planted errors, 0 false alarms on 1 clean diffs.',
    'Cases · 1 of 5',
    'Cart',
    'from abcdef12 · 5 checks',
    'The last run, case by case',
    'before: failed · after: passed',
    'The answers of the last calibration',
    'Add a flag · off by one: found',
    'Rename · clean: pass',
  );
  const bare = await page({ 'get-agent-trials': empty });
  assertInOrder(await bare.screen.frame(), TRIAL_WORDS.noCases.slice(0, 40), 'Calibrate as a reviewer · planted errors and clean diffs', 'Cases · 0 of 5');
  assert.ok(!bare.screen.hints().some((hint) => ['e', 'r', 'a', 'd', 'i'].includes(hint.keys)));
});

test('a case, a result and an answer are read whole', async () => {
  const { screen } = await page();
  await screen.press('return');
  assertInOrder(await screen.frame(), 'Fix the cart', 'abcdef1234', 'A command passes, in at most 5 minutes', 'npm test', '“done”, in a.ts', '“TODO”, in the changes and the answer', 'Clean', 'Tester', 'Safe', 'own CLI');
  await screen.press('escape', 'down', 'return');
  assertInOrder(await screen.frame(), 'before · failed · npm test', 'exit 1', 'after · passed · npm test');
  // What a command's progress line wrote over is gone, as a terminal would leave it.
  assert.ok(!(await screen.frame()).includes('fetched'));
  assert.ok(!screen.hints().some((hint) => hint.keys === 'e'));
  await screen.press('escape', 'down', 'return');
  assertInOrder(await screen.frame(), 'Planted in b.ts:3', 'Found it');
  await screen.press('escape', 'down', 'return');
  assert.match(await screen.frame(), /No finding\./);
});

test('what is read and then goes says so', async () => {
  const { screen, link } = await page();
  await screen.press('return');
  link.answer('get-agent-trials', empty);
  await screen.run(() => link.emit('agent-profiles-changed'));
  assert.match(await screen.frame(), /That is no longer there/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Cases · 0 of 5/);
});

test('the words of a run and of a calibration say where they are', () => {
  assert.equal(runWords({ ...run, state: 'running', done: 1 }), 'Running · 1 of 2 sessions');
  assert.equal(runWords({ ...run, state: 'failed', error: 'No worktree' }), 'Did not finish · No worktree');
  assert.match(runWords({ ...run, decided: 'adopted' }), /Adopted\.$/);
  assert.match(runWords({ ...run, decided: 'discarded' }), /Discarded\.$/);
  assert.equal(calibrationWords({ ...calibration, state: 'running', done: 1 }), 'Running · 1 of 2 questions');
  const unread = { ...clean, verdict: 'cannot check' as const };
  assert.equal(calibrationWords({ ...calibration, state: 'failed', error: 'Stopped', rows: [unread] }), 'Found 0 of 0 planted errors, 0 false alarms on 1 clean diffs. 1 answers could not be read. The calibration did not finish. Stopped');
  assert.deepEqual(
    trialItems({ ...empty, run: { ...run, results: [] }, calibration: { ...calibration, rows: [] } }).map((item) => item.id),
    ['cases'],
  );
  assert.equal(
    trialDetail(at(trialItems(empty), 0), () => ''),
    null,
  );
  assert.equal(trialRow({ id: 'x', results: [result('after', true)] }).mark, '✓');
});

test('r shows what will run and what it costs, and starts only after a yes to it', async () => {
  const { screen, link } = await page();
  await screen.press('r');
  assertInOrder(await screen.frame(), 'Trials of Reviewer', '2 coding sessions on Claude Code', 'npm test', '[  Run  ]', '[› No ‹]');
  await screen.press('return');
  assert.equal(link.callsOf('start-agent-trials').length, 0);
  assert.match(await screen.frame(), /Cases · 1 of 5/);
  await screen.press('r');
  await pause(screen, 300);
  await screen.press('tab', 'return');
  assert.deepEqual(link.callsOf('start-agent-trials'), [['a1']]);
  assert.match(await screen.frame(), /Cases · 1 of 5/);
});

test('a case changed while the run is read is read again before anything runs', async () => {
  const { screen, link } = await page();
  await screen.press('r');
  await pause(screen, 300);
  link.answer('plan-agent-trials', { ...plan, commands: ['npm run other'] });
  await screen.press('tab', 'return');
  assert.equal(link.callsOf('start-agent-trials').length, 0);
  assert.equal(notice(screen), 'It changed while you read it: read it again.');
  assertInOrder(await screen.frame(), 'npm run other', '[› No ‹]');
  await screen.press('escape');
  assert.match(await screen.frame(), /Cases · 1 of 5/);
});

test('x stops its run; another agent’s run takes the run and the calibration away', async () => {
  const { screen, link } = await page({ 'get-agent-trials': trials({ busyWith: 'a1', run: { ...run, state: 'running' } }) });
  assert.ok(!screen.hints().some((hint) => ['r', 'c', 'a'].includes(hint.keys)));
  await screen.press('x');
  assert.equal(link.callsOf('stop-agent-trials').length, 1);
  const other = await page({ 'get-agent-trials': trials({ busyWith: 'a2', run: null }) });
  assert.match(await other.screen.frame(), /Another agent’s trials are running\./);
  assert.ok(!other.screen.hints().some((hint) => ['r', 'c', 'x'].includes(hint.keys)));
});

test('a result is adopted or discarded only after a yes that says what stays', async () => {
  const { screen, link } = await page();
  await screen.press('a');
  assert.equal(titleOfDialog(screen), 'Adopt v3?');
  await answer(screen, false);
  await screen.press('d');
  assert.equal(titleOfDialog(screen), 'Discard v3?');
  await answer(screen, true);
  await screen.press('a');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('decide-agent-trials'), [
    ['a1', false],
    ['a1', true],
  ]);
  const decided = await page({ 'get-agent-trials': trials({ run: { ...run, decided: 'adopted' } }) });
  assert.ok(!decided.screen.hints().some((hint) => hint.keys === 'a'));
});

test('a calibration asks the project and the repository, says what is asked, and starts after a yes', async () => {
  const { screen, link } = await page();
  await screen.press('c');
  await answer(screen, null);
  await screen.press('c');
  await answer(screen, 'p1');
  await answer(screen, null);
  await screen.press('c');
  await answer(screen, 'p1');
  await answer(screen, '/work/fernwood/api');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.match(asked?.kind === 'confirm' ? asked.text : '', /10 questions with no tool on Claude Code/);
  await answer(screen, false);
  assert.equal(link.callsOf('start-agent-calibration').length, 0);
  await screen.press('c');
  await answer(screen, 'p1');
  await answer(screen, '/work/fernwood');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('start-agent-calibration'), [['a1', 'p1', '/work/fernwood']]);
});

test('i goes to the change of the instructions that waits, and a case is deleted after a yes', async () => {
  const proposal = { profileId: 'a1', instructions: 'New', by: 'user', sourceSessionId: null, at: 'x' };
  const { screen, link } = await page({ 'get-agent-trials': trials({ proposal }) });
  assert.match(await screen.frame(), /today’s instructions and the proposal/);
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete the case “Cart”?');
  await answer(screen, false);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-agent-trial'), [['c1']]);
  await screen.press('i');
  assert.match(await screen.frame(), /A change of the instructions waits/);
});

test('a case is changed in its form and keeps its id', async () => {
  const { screen, link } = await page();
  await screen.press('e');
  assertInOrder(await screen.frame(), 'Case: Cart', 'Axiboard runs the commands you save here', 'Fix the cart', '‹ Fernwood Shop ›', '‹ /work/fernwood ›', 'abcdef1234');
  await screen.press('ctrl+s');
  assert.deepEqual(at(link.callsOf('save-agent-trial'), 0), ['a1', { id: 'c1', name: 'Cart', request: 'Fix the cart', projectId: 'p1', folder: '/work/fernwood', commit: 'abcdef1234', expectations: one.expectations }]);
  assert.match(await screen.frame(), /Cases · 1 of 5/);
});

test('a new case is filled line by line, a line is added and taken away, and what is wrong is said', async () => {
  const { screen, link } = await page({ 'get-agent-trials': empty });
  await screen.press('n');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'The name is empty.');
  await screen.type('Cart');
  await screen.press('tab');
  await screen.type('Fix it');
  await screen.press('tab', 'right', 'tab', 'right', 'tab', 'tab', 'tab');
  await screen.type('npm test');
  await screen.press('tab', 'tab', 'right', 'right', 'tab');
  await screen.type('done');
  await screen.press('ctrl+s');
  assert.deepEqual(at(link.callsOf('save-agent-trial'), 0)[1], {
    name: 'Cart',
    request: 'Fix it',
    projectId: 'p1',
    folder: '/work/fernwood/api',
    commit: 'HEAD',
    expectations: [
      { kind: 'command', command: 'npm test', minutes: 5 },
      { kind: 'present', text: 'done', file: '' },
    ],
  });
});

test('a line that is not checked is left out, and a reviewer judges one', async () => {
  const saved = { ...one, expectations: [{ kind: 'command' as const, command: 'npm test', minutes: 5 }] };
  const { screen, link } = await page({ 'get-agent-trials': trials({ cases: [saved] }) });
  await screen.press('e', 'tab', 'tab', 'tab', 'tab', 'tab', 'left');
  assert.ok(!(await screen.frame()).includes('npm test'));
  // Back once more, around to "A reviewer agrees".
  await screen.press('left', 'tab');
  await screen.type('Is it clean');
  await screen.press('tab', 'right', 'ctrl+s');
  assert.deepEqual(fieldsOf(at(link.callsOf('save-agent-trial'), 0)[1])['expectations'], [{ kind: 'review', criteria: 'Is it clean', reviewerId: 'a1' }]);
});

test('what was written of a case is not left without asking, and a refused one stays', async () => {
  const { screen } = await page({ 'get-agent-trials': empty, 'save-agent-trial': { error: 'No such commit' } });
  await screen.press('n', 'escape');
  assert.match(await screen.frame(), /Cases · 0 of 5/);
  await screen.press('n');
  await screen.type('Cart');
  await screen.press('escape');
  await answer(screen, false);
  assert.match(await screen.frame(), /New case/);
  await screen.press('tab');
  await screen.type('Fix it');
  await screen.press('tab', 'right', 'tab', 'tab', 'tab', 'tab');
  await screen.type('npm test');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'No such commit');
  await screen.press('escape');
  await answer(screen, true);
  assert.match(await screen.frame(), /Cases · 0 of 5/);
});

const work = { projectId: 'p1', folder: '/work/fernwood', head: 'job/1', title: 'Fix' };
const draft = { name: 'Fix', request: 'Fix', projectId: 'p1', folder: '/work/fernwood', commit: 'abc', expectations: [{ kind: 'review', criteria: 'It does what was asked', reviewerId: '' }] };

async function saving(screen: Awaited<ReturnType<typeof page>>['screen'], link: Awaited<ReturnType<typeof page>>['link'], ...replies: (string | boolean | null)[]): Promise<void> {
  let done: Promise<void> = Promise.resolve();
  await screen.run(() => {
    done = saveAsTrial({ link, dialogs: screen.hosts.dialogs.dialogs, navigation: screen.hosts.navigation.navigation }, work);
  });
  for (const reply of replies) await answer(screen, reply);
  await screen.run(() => done);
}

test('work turned down is saved as a case: its agent is picked, and the form opens filled, to save or to leave', async () => {
  const { screen, link } = await page({ 'get-agent-trials': empty, 'draft-agent-trial': draft }, '');
  await saving(screen, link, null);
  assert.equal(link.callsOf('draft-agent-trial').length, 0);
  await saving(screen, link, 'a1');
  assert.deepEqual(link.callsOf('draft-agent-trial'), [[work]]);
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1', tab: 'trials' } } });
  assertInOrder(await screen.frame(), 'New case', 'Fix', 'It does what was asked');
  await saving(screen, link, 'a1');
  assert.equal(titleOfDialog(screen), 'Leave without saving?');
  await answer(screen, false);
  assert.match(await screen.frame(), /New case/);
  await screen.press('escape');
  await answer(screen, true);
  assert.match(await screen.frame(), /Cases · 0 of 5/);
});

test('with no agent a case cannot be saved, and a commit that cannot be read is said', async () => {
  const none = await page({ 'get-agent-profiles': [] }, '');
  await saving(none.screen, none.link);
  assert.equal(notice(none.screen), TRIAL_WORDS.noAgentForTrial);
  const refused = await page({ 'draft-agent-trial': { error: 'No such commit' } }, '');
  await saving(refused.screen, refused.link, 'a1');
  assert.equal(notice(refused.screen), 'No such commit');
});
