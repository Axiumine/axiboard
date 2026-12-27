// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Needs you (shared/src/overview/needs.ts): everything that waits for the user in one list, in the order of the design,
// each thing once, and never a “nothing” that is not sure.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { ago, DAY, factoryOf, failed, HOUR, jobOf, LAB, NOW, partOf, pull, queueItem, queueOf, rowsOf, SHOP, viewIn } = require('../testing/overview-rig');

const waits = (sessionId, kind, askedAt, rest = {}) => ({ sessionId, session: `Session ${sessionId}`, kind, askedAt, ...rest });
const confirmation = (rest = {}) => ({ id: 'c1', sessionId: 'a', title: 'Run a task', details: [], ...rest });
const own = (number, rest = {}) => ({ ...pull(number, rest), role: 'own' });
const toReview = (number, rest = {}) => ({ ...pull(number, rest), role: 'review' });
const left = (id, rest = {}) => queueItem(id, 'rejected', { fix: { sessionId: null, offered: true }, ...rest });
const none = { waiting: { items: [] }, factory: factoryOf([]), queue: queueOf([]), mine: { parts: [partOf([])] }, setup: { folders: [] } };
const needsIn = (values, answers) => viewIn('needs', { ...none, ...values }, answers);
const keysOf = (view) => rowsOf(view).map(({ key }) => key);
const retry = (...sources) => ({ label: 'Retry', action: { op: 'read-again', sources } });
const SIGN_IN = { state: 'missing', text: 'Sign in to GitHub', act: { label: 'Sign in', action: { op: 'sign-in', service: 'github' } } };

test('the eight kinds of need stand in their order, whatever their time', () => {
  const view = needsIn({
    setup: { folders: [{ path: SHOP, name: 'shop', files: 2 }] },
    mine: { parts: [partOf([own(7, { review: 'APPROVED', checks: 'SUCCESS', createdAt: ago(90 * DAY) }), toReview(6, { createdAt: ago(80 * DAY) }), own(5, { checks: 'FAILURE', createdAt: ago(70 * DAY) })])] },
    queue: queueOf([left('q', { since: NOW - 60 * DAY })]),
    factory: factoryOf([jobOf('j', { stage: 'needs-info', since: NOW - 50 * DAY })]),
    waiting: { items: [waits('b', 'question', NOW - 40 * DAY, { callId: 'q', text: 'Which?', more: 0 }), waits('a', 'permission', NOW - HOUR)] },
  });
  assert.deepEqual(keysOf(view), ['Sessions:permission:a:', 'Sessions:question:b:q', 'Factory:j', 'Queue:q', 'Git:github:github.com/acme/shop:5', 'Git:github:github.com/acme/shop:6', 'Git:github:github.com/acme/shop:7', `Settings:${SHOP}`]);
  assert.deepEqual(
    rowsOf(view).map(({ meta }) => meta),
    ['Sessions · 1h', 'Sessions · 40d', 'Factory · 50d', 'Queue · 60d', 'Git · 70d', 'Git · 80d', 'Git · 90d', 'Settings'],
  );
  assert.deepEqual([view.count, view.total, view.isLeast, view.note], ['8 waiting', 8, undefined, undefined]);
  // Each row does what it does in its own widget.
  assert.deepEqual(
    rowsOf(view).map(({ buttons }) => buttons?.map(({ label }) => label)),
    [['Answer'], ['Answer'], ['Answer'], ['Fixer'], undefined, ['Review'], undefined, ['Look']],
  );
});

test('of one kind the oldest comes first, and what has no time last', () => {
  const view = needsIn({ waiting: { items: [waits('new', 'plan', NOW - HOUR), waits('never', 'diff', undefined, { diffId: 'd', file: null }), waits('never2', 'plan'), waits('old', 'question', NOW - DAY, { callId: 'q', text: '', more: 0 })] } });
  assert.deepEqual(
    keysOf(view).map((key) => key.split(':')[2]),
    ['old', 'new', 'never', 'never2'],
  );
});

test('a session stands once, for the first of its reasons; an app outside Axiboard under its name', () => {
  const view = needsIn({ waiting: { items: [waits('a', 'question', NOW - DAY, { callId: 'q', text: 'Which?', more: 0 }), waits('a', 'confirmation', NOW - HOUR, { confirmation: confirmation() }), waits('client:notes', 'confirmation', NOW, { confirmation: confirmation({ id: 'c2', client: 'client:notes' }) })] } });
  assert.deepEqual(
    rowsOf(view).map(({ key, meta }) => [key, meta]),
    [
      ['Sessions:confirmation:c1', 'Sessions · 1h'],
      ['Apps:confirmation:c2', 'Apps · just now'],
    ],
  );
});

test('a pull request waits for the user only when there is something to do about it', () => {
  const placesOf = (...items) => rowsOf(needsIn({ mine: { parts: [partOf([...items, own(99, { checks: 'FAILURE' })])] } })).map(({ text }) => text.split(' ')[0]);
  for (const [item, isThere] of [
    [own(1), false],
    [own(1, { checks: 'SUCCESS' }), false],
    [own(1, { review: 'REVIEW_REQUIRED' }), false],
    [own(1, { review: 'APPROVED' }), true],
    [own(1, { review: 'APPROVED', draft: true }), false],
    [own(1, { review: 'APPROVED', checks: 'PENDING' }), false],
    [own(1, { review: 'CHANGES_REQUESTED' }), true],
    [toReview(1), true],
    [{ service: 'github', repoPath: SHOP, number: 1, title: '', author: '', role: 'merged', mergedAt: ago(HOUR) }, false],
  ])
    assert.equal(placesOf(item).includes('#1'), isThere, JSON.stringify(item));
});

test('a commit that was rejected waits only when nobody deals with it', () => {
  const queue = queueOf([left('a'), queueItem('b', 'rejected'), left('c', { fix: { sessionId: 's', offered: false } }), queueItem('d', 'queued')]);
  assert.deepEqual(keysOf(needsIn({ queue })), ['Queue:a']);
});

test('the pull request of a job of the factory is told once, with its job', () => {
  const jobs = [jobOf('j', { stage: 'pr-ready', prNumber: 5, folder: SHOP }), jobOf('k', { prNumber: 6, prUrl: 'https://github.com/acme/shop/pull/6' })];
  const parts = [partOf([own(5, { checks: 'FAILURE' }), own(6, { checks: 'FAILURE' }), own(7, { checks: 'FAILURE' })]), partOf([own(5, { ...LAB, checks: 'FAILURE' })], LAB)];
  const view = needsIn({ factory: factoryOf(jobs), mine: { parts } });
  assert.deepEqual(
    rowsOf(view).map(({ text, icon }) => [text, icon]),
    [
      ['Job j', 'pull'],
      ['#7 Change 7', 'github'],
      ['!5 Change 5', 'gitlab'],
    ],
  );
  assert.equal(rowsOf(view)[1].lines, 1);
});

test('it is read once all that is on the computer is: the pull requests come later, and it says so', () => {
  for (const name of ['waiting', 'factory', 'queue', 'setup']) assert.deepEqual(needsIn({}, { [name]: undefined }), { state: 'loading' }, name);
  assert.deepEqual(needsIn({}, { mine: undefined }), { state: 'loading' }, 'nothing so far is not nothing');
  const queue = queueOf([left('a')]);
  const reading = needsIn({ queue }, { mine: undefined });
  assert.deepEqual([reading.count, reading.isLeast, reading.note], ['1+ waiting', true, 'Still reading your pull requests']);
  // A queue that is not followed yet is about to be read.
  assert.deepEqual(needsIn({ queue: queueOf([], { target: null }) }), { state: 'loading' });
});

test('nothing waits is said only when everything was read; what the project does not have is not missing', () => {
  assert.deepEqual(needsIn({}), { state: 'empty', text: 'Nothing needs you' });
  const off = { state: 'off', text: 'Off' };
  assert.deepEqual(needsIn({}, { queue: off, factory: off, mine: { state: 'missing', text: 'No repository' } }), { state: 'empty', text: 'Nothing needs you' });
  assert.deepEqual(needsIn({}, { mine: SIGN_IN }), { state: 'ready', body: { kind: 'rows', rows: [], none: 'Nothing needs you' }, note: 'Sign in to GitHub' });
  assert.deepEqual(needsIn({}, { mine: failed('GitHub did not answer.') }), { state: 'error', text: 'GitHub could not be read', why: 'GitHub did not answer.', act: retry('mine') });
});

test('what cannot be read is told under the others, which stay, with what was there before', () => {
  const queue = queueOf([left('a')]);
  const view = needsIn({ queue }, { mine: failed('GitHub did not answer.', { parts: [partOf([toReview(6)])] }) });
  assert.deepEqual(keysOf(view), ['Queue:a', 'Git:github:github.com/acme/shop:6']);
  assert.deepEqual([view.count, view.isLeast, view.asOf, view.trouble], ['2+ waiting', true, NOW - HOUR, { text: 'GitHub could not be read', why: 'GitHub did not answer.', act: retry('mine') }]);
  const part = needsIn({ queue, mine: { parts: [partOf([]), partOf([], { ...LAB, readAt: null, failed: { message: 'No answer.' } })] } });
  assert.deepEqual([part.trouble.text, part.count], ['GitLab could not be read', '1+ waiting']);
  assert.equal(needsIn({ queue, mine: { parts: [partOf([], { isCut: true })] } }).count, '1+ waiting');
  assert.equal(needsIn({ queue }, { mine: SIGN_IN }).note, 'Sign in to GitHub');
});

test('with none of its tabs read it says so, and not that nothing waits', () => {
  const no = failed('No access.');
  const view = needsIn({}, { waiting: no, factory: no, queue: no, mine: no, setup: no });
  assert.equal(view.state === 'empty', false, JSON.stringify(view));
  assert.match(JSON.stringify(view), /could not be read/i);
});
