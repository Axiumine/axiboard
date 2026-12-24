// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The key numbers of a project (shared/src/overview/widgets/kpi.ts): each is read by itself, says why it is not known, and
// never shows as zero what could not be read.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { failed, HOUR, itemOf, LAB, NOW, openSession, partOf, phaseOf, planOf, pull, viewIn, without } = require('../testing/overview-rig');

const cost = (parts, rest = {}) => ({ parts, ...rest });
const paid = { cli: 'claude', usd: 3, billing: 'api', unpriced: [] };
const estimated = { cli: 'codex', usd: 7.5, billing: 'plan', unpriced: [] };
const values = {
  sessions: { sessions: [] }, waiting: { items: [] }, plan: planOf([]), pulls: { parts: [partOf([])] }, cost: cost([paid]),
};
const viewWith = (changes, answers) => viewIn('kpi', { ...values, ...changes }, answers);
const figure = (view, key) => view.body.figures.find(one => one.key === key);
const said = (view, key) => without(figure(view, key), 'key', 'label');
const PULLS = { op: 'open-tab', tab: 'git', view: 'pulls' };
const retry = (...sources) => ({ label: 'Retry', action: { op: 'read-again', sources } });

test('it is read once one of its sources has answered: the others say that they are still being read', () => {
  assert.deepEqual(viewIn('kpi', {}), { state: 'loading' });
  const view = viewIn('kpi', { waiting: { items: [] } });
  assert.deepEqual(view.body.figures.map(({ key, label, value }) => [key, label, value]), [
    ['working', 'working', '…'], ['waiting', 'need you', '0'], ['phases', 'phases', '…'], ['todos', 'open todos', '…'],
    ['pulls', 'open PRs', '…'], ['checks', 'checks failed', '…'], ['cost', 'cost · week', '…'],
  ]);
  assert.equal(said(view, 'working').hint, 'Still being read');
  assert.equal(view.trouble, undefined);
});

test('with nothing going on every number is a zero, and a plan that is not there is not 0 of 0', () => {
  const view = viewWith({ cost: cost([]) });
  assert.deepEqual(view.body.figures.map(({ key, value }) => [key, value]), [
    ['working', '0'], ['waiting', '0'], ['phases', '–'], ['todos', '0'], ['pulls', '0'], ['checks', '0'], ['cost', '$0.00'],
  ]);
  assert.deepEqual(said(view, 'phases'), { value: '–', hint: 'No plan yet', open: { op: 'open-tab', tab: 'plan' } });
  assert.deepEqual(said(view, 'waiting'), { value: '0', isFirst: true, open: { op: 'open-sessions', step: 'attention' } });
});

test('what works opens alone, and more of them as a list; one that waits or ended does not work', () => {
  const work = (...sessions) => said(viewWith({ sessions: { sessions } }), 'working');
  const idle = [openSession('i'), openSession('w', { busy: true }, { asks: true }), openSession('e', { busy: true, exited: true })];
  assert.deepEqual(work(...idle), { value: '0', open: { op: 'open-sessions', step: 'working' } });
  assert.deepEqual(work(...idle, openSession('a', { busy: true })), { value: '1', tone: 'busy', open: { op: 'open-session', id: 'a' } });
  assert.deepEqual(work(openSession('a', { subagents: true }), openSession('b', { busy: true })), { value: '2', tone: 'busy', open: { op: 'open-sessions', step: 'working' } });
});

test('who needs the user is counted once, and opens the one that waits for longest', () => {
  const waiting = { items: [
    { sessionId: 'a', session: 'A', kind: 'permission', askedAt: NOW - HOUR }, { sessionId: 'a', session: 'A', kind: 'attention' },
    { sessionId: 'b', session: 'B', kind: 'plan', askedAt: NOW - 2 * HOUR },
  ] };
  assert.deepEqual(said(viewWith({ waiting }), 'waiting'), {
    value: '2', tone: 'warn', isFirst: true, hint: 'Opens the session that waits for longest', open: { op: 'open-session', id: 'b' },
  });
});

test('the phases are told with those of the archive, the todos without', () => {
  const plan = planOf([phaseOf('1', [], { done: true, archivedAt: '2026-12-01T00:00:00Z' }), phaseOf('2', [], { done: true }), phaseOf('3')],
    [itemOf('a'), itemOf('b', { done: true }), itemOf('c', { archivedAt: '2026-12-01T00:00:00Z' })]);
  const view = viewWith({ plan });
  assert.deepEqual(said(view, 'phases'), { value: '2/3', hint: 'Phases done, of all of them', open: { op: 'open-tab', tab: 'plan' } });
  assert.deepEqual(said(view, 'todos'), { value: '1', open: { op: 'open-tab', tab: 'todos' } });
});

test('the pull requests of all the repositories are counted together, with those whose checks failed', () => {
  const lab = partOf([pull(1, { service: 'gitlab', checks: 'FAILURE' })], LAB);
  const view = viewWith({ pulls: { parts: [partOf([pull(1), pull(2, { checks: 'ERROR' }), pull(3, { checks: 'PENDING' })]), lab] } });
  assert.deepEqual(said(view, 'pulls'), { value: '4', open: PULLS });
  assert.deepEqual(said(view, 'checks'), { value: '2', tone: 'bad', isFirst: true, open: PULLS });
});

test('a repository that was not read, or not all of it, makes the numbers the least there are', () => {
  const pullsOf = (...parts) => { const view = viewWith({ pulls: { parts } }); return [said(view, 'pulls').value, said(view, 'checks').value, view.trouble, view]; };
  const never = partOf([], { ...LAB, readAt: null, failed: { message: 'No answer.' } });
  const [open, checks, trouble, view] = pullsOf(partOf([pull(1), pull(2, { checks: 'FAILURE' })]), never);
  assert.deepEqual([open, checks], ['2+', '1+']);
  assert.deepEqual(trouble, { text: '1 of 2 repositories could not be read', why: 'lab: No answer.', act: retry('pulls') });
  assert.equal(said(view, 'pulls').hint, '1 of 2 repositories could not be read: lab: No answer.');
  // None of what was read is not none at all.
  assert.deepEqual(pullsOf(never).slice(0, 2), ['–', '–']);
  const many = partOf([pull(1)], { total: 140 });
  const [all, failedOnes, , listed] = pullsOf(many);
  assert.deepEqual([all, failedOnes, said(listed, 'checks').hint], ['140', '–', 'Not all the pull requests are listed']);
});

test('without a service there is nothing to say of pull requests; without its login there is a dash that asks for it', () => {
  const keys = answer => viewWith({}, { pulls: answer }).body.figures.map(({ key }) => key);
  assert.deepEqual(keys({ state: 'missing', text: 'No repository on GitHub or GitLab' }), ['working', 'waiting', 'phases', 'todos', 'cost']);
  const signIn = { state: 'missing', text: 'Sign in to GitHub', act: { label: 'Sign in', action: { op: 'sign-in', service: 'github' } } };
  assert.deepEqual(keys(signIn).slice(4, 6), ['pulls', 'checks']);
  assert.deepEqual(said(viewWith({}, { pulls: signIn }), 'pulls'), { value: '–', hint: 'Sign in to GitHub', open: { op: 'sign-in', service: 'github' } });
});

test('what was paid and what is an estimate are two numbers, and never one', () => {
  const figuresOf = (parts, rest) => viewWith({ cost: cost(parts, rest) }).body.figures.slice(6).map(({ label, value, open }) => [label, value, open.tab]);
  assert.deepEqual(figuresOf([paid]), [['cost · week', '$3.00', 'activity']]);
  assert.deepEqual(figuresOf([estimated]), [['estimated · week', '($7.50)', 'activity']]);
  assert.deepEqual(figuresOf([paid, estimated], { isPartial: true }), [['cost · week', '$3.00+', 'activity'], ['estimated · week', '($7.50+)', 'activity']]);
  const off = viewWith({}, { cost: { state: 'off', text: 'Tokens and cost are off for this project' } });
  assert.deepEqual(figure(off, 'cost'), { key: 'cost', label: 'cost · week', value: '–', hint: 'Tokens and cost are off for this project' });
});

test('a number that cannot be read is a dash with why, the others stay, and one Retry reads all that failed', () => {
  const view = viewWith({}, { sessions: failed('No access.'), plan: failed('No access.'), cost: failed('Slow.') });
  assert.deepEqual(said(view, 'working'), { value: '–', hint: 'Could not read the sessions: No access.' });
  assert.deepEqual([figure(view, 'waiting').value, figure(view, 'cost').value], ['0', '–']);
  assert.deepEqual([view.trouble, view.asOf], [
    { text: 'Could not read the sessions, the plan and the costs', why: 'No access.\nSlow.', act: retry('sessions', 'plan', 'cost') }, undefined,
  ]);
  assert.deepEqual(viewWith({}, { plan: failed('') }).trouble, { text: 'Could not read the plan', act: retry('plan') });
});

test('what was read before stands in the place of what failed, with its time', () => {
  const pulls = { parts: [partOf([], { failed: { message: 'Limit reached.' } })] };
  const plan = { state: 'error', message: 'Slow.', last: { value: planOf([phaseOf('1')]), readAt: NOW - 3 * HOUR } };
  const view = viewWith({ pulls }, { plan, waiting: failed('No.', { items: [] }), cost: failed('Slow.', cost([paid, estimated])) });
  assert.equal(said(view, 'phases').value, '0/1');
  assert.equal(said(view, 'phases').hint, 'As of 11:05. Could not read the plan: Slow. Phases done, of all of them');
  assert.equal(said(view, 'waiting').hint, 'As of 13:05. Could not read what waits for you: No.');
  assert.deepEqual([said(view, 'cost').value, said(view, 'estimated').value], ['$3.00', '($7.50)']);
  assert.match(said(view, 'cost').hint, /^As of 13:05\. Could not read the costs: Slow\. Claude Code: counted from the tokens/);
  assert.equal(view.asOf, NOW - 3 * HOUR, 'the oldest of what is shown');
  assert.deepEqual(view.trouble.act, retry('waiting', 'plan', 'cost', 'pulls'));
  assert.equal(view.trouble.why, "No.\nSlow.\nshop: Limit reached.");
  const partial = viewWith({}, { cost: failed('Slow.', cost([paid], { isPartial: true })) });
  assert.equal(said(partial, 'cost').value, '$3.00+');
});
