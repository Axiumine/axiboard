// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The states of a widget, made of what its sources answered (shared/src/overview/{view-state,registry,repo-parts,gaps,
// visit,activity-off}.ts): what is off, still being read, failed, read in part or from before is never told as nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { fromSources, softSource, withTime } = require('../shared/src/overview/view-state');
const { viewOf, WIDGETS } = require('../shared/src/overview/registry');
const Parts = require('../shared/src/overview/repo-parts');
const { gapsIn, joinedView, listed } = require('../shared/src/overview/gaps');
const { countsFrom } = require('../shared/src/overview/visit');
const { SOURCE_KINDS } = require('../shared/src/overview/sources');
const { DAY, failed, HOUR, inputOf, MINUTE, NOW, ready } = require('../testing/overview-rig');

const rowsOf = (count) => ({ kind: 'rows', rows: Array.from({ length: count }, (_, i) => ({ key: String(i), icon: 'dot', text: String(i) })) });
/** As many rows as the two sources say; none is an empty widget. */
const build = ({ plan, waiting }) => (plan + waiting ? { state: 'ready', body: rowsOf(plan + waiting) } : { state: 'empty', text: 'Nothing' });
const view = (sources) => fromSources(inputOf(sources), ['plan', 'waiting'], build);
const retry = (...sources) => ({ label: 'Retry', action: { op: 'read-again', sources } });
const turnOn = { label: 'Turn on', action: { op: 'turn-on', what: 'queue' } };

test('a widget is off when a source is, and says how to turn it on, before anything else', () => {
  const off = { state: 'off', text: 'It is off', act: turnOn };
  assert.deepEqual(view({ plan: failed('No'), waiting: off }), { state: 'off', text: 'It is off', act: turnOn });
  assert.deepEqual(view({ waiting: { state: 'missing', text: 'No GitHub repository' } }), { state: 'missing', text: 'No GitHub repository' });
});

test('until every source has answered it is being read, though one has failed already', () => {
  assert.deepEqual(view({}), { state: 'loading' });
  assert.deepEqual(view({ plan: ready(1) }), { state: 'loading' });
  assert.deepEqual(view({ plan: failed('No') }), { state: 'loading' });
});

test('with every source it is what was built of them', () => {
  assert.deepEqual(view({ plan: ready(1), waiting: ready(1) }), { state: 'ready', body: rowsOf(2) });
  assert.deepEqual(view({ plan: ready(0), waiting: ready(0) }), { state: 'empty', text: 'Nothing' });
});

test('a source that failed is an error with its reason, and never nothing', () => {
  assert.deepEqual(view({ plan: failed('The disk is full.'), waiting: ready(0) }), {
    state: 'error',
    text: 'Could not read the plan',
    why: 'The disk is full.',
    act: retry('plan'),
  });
  assert.deepEqual(view({ plan: failed(''), waiting: ready(0) }), { state: 'error', text: 'Could not read the plan', act: retry('plan') });
  // What was there before had nothing to show: that is not said as if it were of now.
  assert.equal(view({ plan: failed('No', 0), waiting: ready(0) }).last, undefined);
});

test('what failed shows the last there was, with the oldest time of what failed, and reads all of it again', () => {
  const older = { state: 'error', message: 'Slow', last: { value: 1, readAt: NOW - 3 * HOUR } };
  assert.deepEqual(view({ plan: failed('No', 2), waiting: older }), {
    state: 'error',
    text: 'Could not read the plan',
    why: 'No\nSlow',
    act: retry('plan', 'waiting'),
    last: { state: 'ready', body: rowsOf(3), asOf: NOW - 3 * HOUR },
  });
  assert.equal(view({ plan: failed('No', 2), waiting: failed('No', 1) }).why, 'No', 'the same reason is said once');
  assert.equal(view({ plan: failed('No', 2), waiting: failed('No') }).last, undefined, 'one of them never was read');
  assert.deepEqual(view({ plan: failed('No', 2), waiting: ready(1) }).last, { state: 'ready', body: rowsOf(3), asOf: NOW - HOUR }, 'the other was read now');
});

test('a widget that can do without a source takes its last value, or nothing', () => {
  const soft = (answer) => softSource(inputOf({ plan: answer }), 'plan');
  assert.deepEqual([soft(ready(7)), soft(failed('No', 6)), soft(failed('No')), soft({ state: 'off', text: '' }), soft(undefined)], [7, 6, null, null, null]);
});

test('what is from an earlier visit is told with its time, once it is more than five minutes old', () => {
  const list = { state: 'ready', body: rowsOf(1) };
  const timed = (answers, one = list) => withTime(one, inputOf(answers), ['plan', 'waiting']);
  const earlier = (age) => ready(1, { readAt: NOW - age, isEarlier: true });
  assert.equal(timed({ plan: earlier(5 * MINUTE), waiting: ready(1) }), list);
  assert.deepEqual(timed({ plan: earlier(6 * MINUTE), waiting: earlier(HOUR) }), { ...list, asOf: NOW - HOUR });
  assert.equal(timed({ plan: ready(1, { readAt: NOW - HOUR }) }), list, 'nothing has changed since');
  assert.deepEqual(timed({ plan: earlier(HOUR) }, { ...list, asOf: NOW - DAY }).asOf, NOW - DAY);
  assert.deepEqual(timed({ plan: earlier(HOUR) }, { state: 'empty', text: 'Nothing' }), { state: 'empty', text: 'Nothing', asOf: NOW - HOUR });
  const error = { state: 'error', text: 'No' };
  assert.equal(timed({ plan: earlier(HOUR) }, error), error);
});

test('a widget that breaks says so and tells who draws it, and nothing it throws goes further', () => {
  const broken = inputOf(Object.fromEntries(Object.keys(SOURCE_KINDS).map((name) => [name, ready(null)])));
  const told = [];
  assert.deepEqual(
    viewOf('phases', broken, (id, error) => told.push([id, error instanceof TypeError])),
    { state: 'error', text: 'Could not show this widget.' },
  );
  assert.deepEqual(told, [['phases', true]]);
  assert.equal(viewOf('phases', broken).state, 'error');
  assert.equal(
    viewOf('phases', broken, () => {
      throw new Error('the report fails too');
    }).state,
    'error',
  );
});

test('every widget with sources is being read before they answer, and tells their time after', () => {
  for (const [id, { sources }] of Object.entries(WIDGETS)) {
    if (!sources.length) assert.equal(viewOf(id, inputOf({})).state, 'ready', id);
    else assert.equal(viewOf(id, inputOf({})).state, 'loading', id);
  }
});

const part = (name, extra = {}) => ({ key: name, name, service: 'github', repoPath: `/w/${name}`, items: [], total: 0, readAt: NOW, ...extra });
const down = (message, extra) => ({ failed: { message }, ...extra });

test('repositories put together: their items, how many there are, and only the least where one was not counted', () => {
  const whole = [part('shop', { items: ['a', 'b'], total: 2 }), part('api', { items: ['c'], total: 1204 })];
  assert.deepEqual(Parts.itemsOf(whole), ['a', 'b', 'c']);
  assert.deepEqual(Parts.totalOf(whole), { isWhole: true, count: 1206 });
  assert.deepEqual(Parts.partsSummary(whole, 'pulls', 'open'), { count: '1,206 open', total: 1206 });
  assert.deepEqual(Parts.totalOf([...whole, part('web', { readAt: null, total: 9 })]), { isWhole: false, atLeast: 1206 });
  assert.deepEqual(Parts.totalOf([part('shop', { total: 40, isCut: true })]), { isWhole: false, atLeast: 40 });
  assert.deepEqual(Parts.partsSummary([part('shop', { total: 40, isCut: true })], 'pulls', 'open'), { count: '40+ open', total: 40, isLeast: true });
});

test('a repository that failed keeps its items with their time, and what failed is said', () => {
  const parts = [part('shop', { items: ['a'], total: 1, ...down('The limit is used up.', { readAt: NOW - HOUR }) }), part('api', down('The limit is used up.', { readAt: null })), part('web', { items: ['b'], total: 1 })];
  assert.deepEqual(Parts.partsSummary(parts, 'pulls', 'open'), {
    count: '2+ open',
    total: 2,
    isLeast: true,
    asOf: NOW - HOUR,
    trouble: { text: '2 of 3 repositories could not be read', why: 'shop, api: The limit is used up.', act: retry('pulls') },
  });
  assert.equal(Parts.partTime(parts[0], NOW), 'as of 13:05');
  assert.equal(Parts.partTime(parts[1], NOW), '');
  assert.equal(Parts.partTime(parts[2], NOW), '');
  assert.equal(Parts.troubleOf([part('shop')], 'pulls'), undefined);
});

test('a service nobody is signed in to is called by its name, and so is the only repository there is', () => {
  const text = (...parts) => Parts.troubleOf(parts, 'pulls').text;
  const service = (name) => part(name, { repoPath: '', ...down('Sign in.') });
  assert.equal(text(service('GitHub'), part('web')), 'GitHub could not be read');
  assert.equal(text(service('GitHub'), service('GitLab')), 'GitHub and GitLab could not be read');
  assert.equal(text(service('GitHub'), part('web', down('No'))), '2 of 2 repositories could not be read');
  assert.equal(text(part('shop', down('No'))), 'Could not read the pull requests');
});

const gaps = (sources, names = Object.keys(sources)) => gapsIn(inputOf(sources), names);

test('a widget that joins many sources names what is still being read and what a service asks for', () => {
  const signIn = { state: 'missing', text: 'Sign in to GitHub to see pull requests', act: { label: 'Sign in', action: { op: 'sign-in', service: 'github' } } };
  assert.deepEqual(gaps({ mine: signIn, plan: undefined }), { reading: ['plan'], todo: 'Sign in to GitHub to see pull requests' });
  assert.deepEqual(gaps({ mine: { state: 'missing', text: 'No GitHub repository' }, factory: { state: 'off', text: 'Off' } }), { reading: [] });
  assert.deepEqual(gaps({ queue: ready({ target: null }) }).reading, ['queue']);
  assert.deepEqual(gaps({ queue: ready({ target: 'main' }) }).reading, []);
});

test('what failed is named by the service or the repositories, each reason once', () => {
  const text = (sources) => gaps(sources).trouble.text;
  const parted = (...parts) => ready({ parts });
  const gitlab = { service: 'gitlab' };
  assert.equal(text({ mine: parted(part('shop', down('No')), part('web', gitlab)) }), 'GitHub could not be read');
  assert.equal(text({ mine: parted(part('shop', down('No')), part('api'), part('web')) }), '1 of 3 repositories could not be read');
  assert.equal(text({ mine: parted(part('shop', down('No')), part('api', { ...gitlab, ...down('No') }), part('web', gitlab)) }), 'GitHub and 1 of 3 repositories could not be read');
  assert.equal(text({ mine: parted(part('x', { service: null, ...down('No') })) }), 'The repository could not be read');
  assert.equal(text({ mine: failed('GitHub did not answer.') }), 'GitHub could not be read');
  assert.equal(text({ mine: failed('No GitLab', { parts: [part('shop')] }) }), 'GitHub could not be read');
  assert.equal(text({ plan: failed('GitHub? No.') }), 'The plan could not be read');
  assert.equal(text({ mine: failed('No GitHub.'), runs: failed('No GitHub.'), plan: failed('No') }), 'GitHub and the plan could not be read');
  assert.deepEqual(gaps({ mine: failed('Off.'), plan: failed('Off.\nLow.'), waiting: failed('') }).trouble.act, retry('mine', 'plan', 'waiting'));
  assert.equal(gaps({ mine: failed('Off.'), plan: failed('Off.\nLow.') }).trouble.why, 'Off.\nLow.');
  assert.equal('why' in gaps({ plan: failed('') }).trouble, false);
});

test('the time told is the oldest of what is shown in place of what failed', () => {
  const old = part('shop', { items: ['a'], total: 1, ...down('No', { readAt: NOW - 2 * HOUR }) });
  assert.equal(gaps({ mine: ready({ parts: [old, part('api')] }), plan: failed('No', 1) }).asOf, NOW - 2 * HOUR);
  assert.equal(gaps({ plan: failed('No', 1) }).asOf, NOW - HOUR);
  assert.equal('asOf' in gaps({ mine: ready({ parts: [{ ...old, items: [] }] }) }), false);
});

test('nothing to show is said only when everything was read', () => {
  const none = (given) => joinedView({ rows: [], none: 'Nothing needs you' }, { reading: [], ...given });
  const trouble = { text: 'The plan could not be read', act: retry('plan') };
  assert.deepEqual(none({}), { state: 'empty', text: 'Nothing needs you' });
  assert.deepEqual(none({ reading: ['plan'] }), { state: 'loading' });
  assert.deepEqual(none({ reading: ['plan'], trouble }), { state: 'error', ...trouble });
  assert.deepEqual(none({ todo: 'Sign in to GitHub' }), { state: 'ready', body: { kind: 'rows', rows: [], none: 'Nothing needs you' }, note: 'Sign in to GitHub' });
});

test('the rows there are come with what is missing', () => {
  const { rows } = rowsOf(2);
  const trouble = { text: 'The plan could not be read', act: retry('plan') };
  assert.deepEqual(joinedView({ rows, none: '', count: '2' }, { reading: [] }), { state: 'ready', body: { kind: 'rows', rows }, count: '2', total: 2 });
  assert.deepEqual(joinedView({ rows, none: '', note: 'Last 24 hours', isLeast: true }, { reading: ['queue', 'plan'], todo: 'Sign in', trouble, asOf: 5 }), {
    state: 'ready',
    body: { kind: 'rows', rows },
    total: 2,
    isLeast: true,
    note: 'Last 24 hours · Still reading the merge queue and the plan · Sign in',
    trouble,
    asOf: 5,
  });
  assert.deepEqual([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(listed), ['', 'a', 'a and b', 'a, b and c']);
});

test('what is new is counted from the end of the last visit, or of the last day during the first one', () => {
  assert.equal(countsFrom(NOW - HOUR, NOW), NOW - HOUR);
  assert.equal(countsFrom(null, NOW), NOW - DAY);
});
