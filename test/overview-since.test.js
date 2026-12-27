// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Since you left (shared/src/overview/since.ts): what happened after the user's last visit, the latest first, and when
// a list that was cut may miss something.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { sinceOf } = require('../shared/src/overview/since');
const { ago, DAY, factoryOf, failed, HOUR, inputOf, itemOf, jobOf, LAB, MINUTE, NOW, partOf, phaseOf, planOf, pull, ready, rowsOf, SHOP, viewIn } = require('../testing/overview-rig');

const THEN = NOW - 5 * HOUR;
const visitsOf = (finished = [], sinceAt = THEN) => ({ sinceAt, finished });
const finished = (sessionId, at, title = `Session ${sessionId}`) => ({ sessionId, title, at });
const merged = (number, at, rest = {}) => ({ service: 'github', repoPath: SHOP, number, title: `Change ${number}`, author: 'ada', role: 'merged', mergedAt: at, ...rest });
const run = (id, rest = {}) => ({
  service: 'github',
  repoPath: SHOP,
  id,
  number: id,
  workflow: 'CI',
  title: `Commit ${id}`,
  branch: 'main',
  verdict: 'failed',
  word: 'failed',
  startedAt: ago(HOUR),
  took: 10 * MINUTE,
  ...rest,
});
const ended = (id, stage, at, rest = {}) => ({ id, title: `Job ${id}`, stage, at, ...rest });
const none = { visits: visitsOf(), pulls: { parts: [] }, mine: { parts: [] }, runs: { parts: [] }, plan: planOf([]), factory: factoryOf([]) };
const sinceIn = (values, answers) => viewIn('since', { ...none, ...values }, answers);
const textsOf = (view) => rowsOf(view).map(({ text, meta }) => `${text} · ${meta}`);
const retry = (...sources) => ({ label: 'Retry', action: { op: 'read-again', sources } });
const many = (count, make) => Array.from({ length: count }, (_, index) => make(index));

test('everything that happened is one list, the latest first, and what was there before is not in it', () => {
  const view = sinceIn({
    visits: visitsOf([finished('a', NOW - 10 * MINUTE), finished('old', THEN - 1, '')]),
    pulls: { parts: [partOf([pull(3, { createdAt: ago(20 * MINUTE) }), pull(2, { createdAt: ago(6 * HOUR) })])] },
    mine: { parts: [partOf([merged(1, ago(30 * MINUTE))])] },
    runs: { parts: [partOf([run(8), run(9, { verdict: 'passed' })])] },
    plan: planOf([phaseOf('p', [itemOf('i', { done: true, doneAt: ago(2 * HOUR) })], { done: true, doneAt: ago(HOUR) })]),
    factory: factoryOf([], { ended: [ended('j', 'merged', NOW - 3 * HOUR, { prNumber: 30 })] }),
  });
  assert.deepEqual(textsOf(view), ['Finished: Session a · 10m', 'Opened #3 Change 3 · 20m', 'Merged #1 Change 1 · 30m', 'Failed: CI on main · 50m', 'Phase done: Phase p · 1h', 'Done: Item i · 2h', 'Factory merged #30 Job j · 3h']);
  assert.deepEqual([view.count, view.total, view.note, view.isLeast], ['last here 09:05', 7, undefined, undefined]);
  assert.deepEqual(
    rowsOf(view).map(({ icon, tone, detail, open }) => [icon, tone, detail, open]),
    [
      ['session', 'good', undefined, { op: 'open-session', id: 'a' }],
      ['pull', 'info', 'ada', { op: 'open-pull-request', repoPath: SHOP, number: 3 }],
      ['merge', 'good', 'ada', { op: 'open-pull-request', repoPath: SHOP, number: 1 }],
      ['cross', 'bad', 'Commit 8', { op: 'open-run', repoPath: SHOP, runId: 8 }],
      ['phase', 'good', undefined, { op: 'open-tab', tab: 'plan', view: 'p' }],
      ['check', 'good', undefined, { op: 'open-tab', tab: 'plan', view: 'p' }],
      ['merge', 'good', undefined, { op: 'open-job', jobId: 'j' }],
    ],
  );
});

test('on the first visit it is of the last 24 hours, and says so', () => {
  const view = sinceIn({ visits: visitsOf([finished('a', NOW - 23 * HOUR), finished('b', NOW - 25 * HOUR)], null) });
  assert.deepEqual([textsOf(view), view.count, view.note], [['Finished: Session a · 23h'], undefined, 'Last 24 hours']);
  assert.deepEqual(sinceIn({ visits: visitsOf([], null) }), { state: 'empty', text: 'Nothing new in the last 24 hours' });
  assert.deepEqual(sinceIn({}), { state: 'empty', text: 'Nothing new since 09:05' });
  assert.deepEqual(sinceIn({ visits: visitsOf([], NOW - DAY) }).text, 'Nothing new since Dec 22, 14:05');
});

test('a pull request that was merged is told once, though it still stands among the open ones', () => {
  const pulls = { parts: [partOf([pull(1, { createdAt: ago(HOUR) }), pull(2, { createdAt: ago(HOUR) })]), partOf([pull(1, { ...LAB, createdAt: ago(HOUR), author: '' })], LAB)] };
  const mine = { parts: [partOf([{ ...pull(9), role: 'own' }, merged(1, ago(MINUTE), { url: 'https://github.com/acme/shop/pull/1' })]), partOf([merged(7, ago(2 * MINUTE), LAB)], LAB)] };
  const view = sinceIn({ pulls, mine });
  assert.deepEqual(
    rowsOf(view).map(({ text, icon, detail }) => [text, icon, detail]),
    [
      ['Merged #1 Change 1', 'github', 'shop · ada'],
      ['Merged !7 Change 7', 'gitlab', 'lab · ada'],
      ['Opened #2 Change 2', 'github', 'shop · ada'],
      ['Opened !1 Change 1', 'gitlab', 'lab'],
    ],
  );
  assert.deepEqual(
    [rowsOf(view)[0].open, rowsOf(view)[1].open],
    [
      { op: 'open-pull-request', repoPath: SHOP, number: 1, url: 'https://github.com/acme/shop/pull/1' },
      { op: 'open-merge-request', repoPath: LAB.repoPath, iid: 7, isMerged: true },
    ],
  );
  assert.equal(rowsOf(sinceIn({ pulls: { parts: [partOf([pull(1, { createdAt: ago(HOUR), author: '' })])] } }))[0].detail, undefined);
});

test('what the factory did is told in its words, with its pull request; what it needs too', () => {
  const at = NOW - HOUR;
  const jobs = [jobOf('q', { stage: 'needs-info' }), jobOf('h', { stage: 'needs-human', since: null }), jobOf('p', { stage: 'pr-ready', prNumber: 5 }), jobOf('l', { stage: 'pr-ready' }), jobOf('runs')];
  const factory = factoryOf(jobs, { ended: [ended('m', 'merged', at, { prNumber: 6, folder: SHOP }), ended('n', 'merged', at), ended('r', 'rejected', at, { prNumber: 7, folder: SHOP }), ended('s', 'stopped', at)] });
  const pulls = { parts: [partOf([5, 6, 7].map((number) => pull(number, { createdAt: ago(2 * HOUR) })))] };
  assert.deepEqual(
    rowsOf(sinceIn({ factory, pulls })).map(({ text, icon, tone }) => [text, icon, tone]),
    [
      ['Factory needs you: Job q', 'question', 'warn'],
      ['Factory opened #5 Job p', 'pull', 'info'],
      ['Factory finished Job l', 'branch', 'info'],
      ['Factory merged #6 Job m', 'merge', 'good'],
      ['Factory merged Job n', 'merge', 'good'],
      ['Factory rejected Job r', 'cross', 'bad'],
      ['Factory stopped Job s', 'cross', 'bad'],
      // The one of a job that was rejected is left to the user.
      ['Opened #7 Change 7', 'pull', 'info'],
    ],
  );
});

test('a run that failed says of which branch and repository, where that is not plain', () => {
  const runs = { parts: [partOf([run(8, { branch: '', title: '', took: null })])] };
  const { text, detail, meta } = rowsOf(sinceIn({ runs }))[0];
  assert.deepEqual([text, detail, meta], ['Failed: CI', undefined, '1h']);
  const both = rowsOf(sinceIn({ runs: { parts: [...runs.parts, partOf([run(3, LAB)], LAB)] } }));
  assert.deepEqual(
    both.map((one) => [one.icon, one.detail]),
    [
      ['gitlab', 'lab · Commit 3'],
      ['github', 'shop'],
    ],
  );
});

test('it waits for the visit, the plan and the factory; the rest comes later, and it says so', () => {
  for (const name of ['visits', 'plan', 'factory']) assert.deepEqual(sinceIn({}, { [name]: undefined }), { state: 'loading' }, name);
  assert.deepEqual(sinceIn({}, { runs: undefined }), { state: 'loading' });
  assert.equal(sinceIn({ visits: visitsOf([finished('a', NOW)]) }, { runs: undefined }).note, 'Still reading the runs');
  assert.equal(sinceIn({}, { visits: { state: 'off', text: 'Off' } }).state, 'off');
  const first = sinceIn({ visits: visitsOf([finished('a', NOW)], null) }, { pulls: { state: 'missing', text: 'Sign in to GitHub', act: { label: 'Sign in' } } });
  assert.equal(first.note, 'Last 24 hours · Sign in to GitHub');
});

test('what the project does not have is not missing', () => {
  const off = { state: 'off', text: 'Off' };
  const view = sinceIn({ visits: visitsOf([finished('a', NOW)]) }, { factory: off, mine: { state: 'missing', text: 'No repository' }, pulls: off, runs: off });
  assert.deepEqual([textsOf(view), view.note, view.trouble], [['Finished: Session a · just now'], undefined, undefined]);
});

test('what cannot be read leaves the others, with why; alone it is not nothing new', () => {
  const view = sinceIn({ visits: visitsOf([finished('a', NOW)]) }, { plan: failed('Locked.'), runs: failed('GitHub did not answer.', { parts: [partOf([run(8)])] }) });
  assert.deepEqual([textsOf(view), view.asOf], [['Finished: Session a · just now', 'Failed: CI on main · 50m'], NOW - HOUR]);
  assert.deepEqual(view.trouble.act, retry('runs', 'plan'));
  assert.deepEqual(sinceIn({}, { plan: failed('Locked.') }), { state: 'error', text: 'The plan could not be read', why: 'Locked.', act: retry('plan') });
});

test('a list that was cut and has nothing older than the visit may miss something, and says which it is', () => {
  const after = NOW - HOUR;
  const noteOf = (values) => {
    const { note, isLeast } = sinceIn({ visits: visitsOf([finished('a', NOW)]), ...values });
    return [note, isLeast];
  };
  const pullsAt = (...times) => times.map((at, index) => pull(index, { updatedAt: new Date(at).toISOString() }));
  const only = (what) => [`Only the latest ${what} were looked at`, true];
  const whole = [undefined, undefined];
  assert.deepEqual(noteOf({ visits: visitsOf(many(50, (index) => finished(String(index), after))) }), only('sessions'));
  assert.deepEqual(noteOf({ visits: visitsOf(many(49, (index) => finished(String(index), after))) }), whole);
  const endedAt = (at) => ({ factory: factoryOf([], { ended: many(50, (index) => ended(String(index), 'merged', index ? after : at)) }) });
  assert.deepEqual([noteOf(endedAt(after)), noteOf(endedAt(THEN - 1))], [only('jobs of the factory'), whole]);
  const mergedAt = (at) => ({ mine: { parts: [partOf(many(20, (index) => merged(index, new Date(index ? after : at).toISOString())))] } });
  assert.deepEqual([noteOf(mergedAt(after)), noteOf(mergedAt(THEN - 1))], [only('pull requests'), whole]);
  const openOnes = (rest, ...times) => ({ pulls: { parts: [partOf(pullsAt(...times), rest)] } });
  assert.deepEqual(noteOf(openOnes({ total: 90 }, after)), only('pull requests'));
  assert.deepEqual(noteOf(openOnes({ total: 90 }, after, THEN - 1)), whole, 'the oldest listed is from before');
  assert.deepEqual(noteOf(openOnes({}, after)), whole, 'all of them are listed');
  assert.deepEqual(noteOf(openOnes({ total: 90, readAt: null }, after)), whole, 'one never read is a trouble of its own');
  assert.deepEqual(noteOf({ pulls: { parts: [partOf([pull(1, { createdAt: ago(HOUR) })], { isCut: true })] } }), only('pull requests'), 'without a change, by when it was opened');
  assert.deepEqual(noteOf({ runs: { parts: [partOf([run(1)], { total: 900 })] } }), only('runs'));
  // One of several lists may be empty because all of them are cut together.
  const empty = partOf([], { ...LAB, total: 3 });
  assert.deepEqual(noteOf({ runs: { parts: [partOf([run(1, { startedAt: ago(DAY) })]), empty] } }), whole);
  assert.deepEqual(noteOf({ runs: { parts: [partOf([run(1)]), empty] } }), only('runs'));
  assert.deepEqual(noteOf({ runs: { parts: [partOf([run(1)], { total: 900 })] }, ...openOnes({ total: 90 }, after) }), only('pull requests and runs'));
});

test('“nothing new” is not said of what was read only in part', () => {
  const runs = { parts: [partOf([run(1, { verdict: 'passed' })], { total: 900 })] };
  assert.deepEqual(sinceIn({ runs }), { state: 'empty', text: 'Nothing new in what was read' });
  assert.equal(sinceIn({ runs, visits: visitsOf([finished('a', NOW)], null) }).note, 'Last 24 hours · Only the latest runs were looked at');
});

test('the rows can be had without the widget, of what there is so far', () => {
  assert.deepEqual(sinceOf(inputOf({}), THEN), []);
  const visits = ready(visitsOf([finished('a', NOW - HOUR, '')]));
  assert.deepEqual(sinceOf(inputOf({ visits }), null), [{ key: 'session:a', icon: 'session', tone: 'good', text: 'Finished: New session', open: { op: 'open-session', id: 'a' }, meta: '1h' }]);
});
