// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the plan and of the todos (shared/src/overview/widgets/{plan,plan-entry,todos}.ts): how far the plan is,
// its phases, what was finished and by whom, and the todos with how many are opened and closed.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { ago, DAY, HOUR, itemOf, MINUTE, NOW, phaseOf, planOf, rowsOf, viewIn, without, wrongStates } = require('../testing/overview-rig');

/** The Monday of the week of NOW. */
const MONDAY = Date.UTC(2026, 11, 21);
/** The Mondays from `count` weeks ago to the next one. */
const weeksOf = (count) =>
  Array.from({ length: count + 2 }, (_, index) => {
    const at = MONDAY + (index - count) * 7 * DAY;
    return { at, day: new Date(at).getUTCDate(), month: ['Oct', 'Nov', 'Dec'][new Date(at).getUTCMonth() - 9] };
  });
const SINCE = { at: MONDAY - 40 * DAY, day: 'Nov 11' };
const closed = (id, rest = {}) => itemOf(id, { done: true, doneAt: ago(HOUR), ...rest });
const donePhase = (id, rest = {}) => phaseOf(id, [], { done: true, ...rest });
const viewWith = (id, phases, todos = [], rest = {}) => viewIn(id, { plan: planOf(phases, todos, { weeks: weeksOf(8), since: SINCE, ...rest }) });
const inFiles = { store: 'files', since: null };
const openPhase = (view) => ({ op: 'open-tab', tab: 'plan', ...(view && { view }) });
const start = (file, id) => [{ label: 'Start', action: { op: 'start-plan-item', file, id } }];
const tick = (id, done = true) => ({ done: !done, action: { op: 'set-plan-item', id, done } });

test('all of them say when they are being read, off or failed', () => {
  const plan = planOf([phaseOf('1', [itemOf('a'), closed('b')])], [itemOf('t')]);
  for (const id of ['plan', 'phase', 'phases', 'plandone', 'todos', 'quicktodo']) assert.deepEqual(wrongStates(id, { plan }), []);
  assert.deepEqual(wrongStates('todotrend', { plan: planOf([], [itemOf('t', { createdAt: ago(HOUR) })], { weeks: weeksOf(8), since: SINCE }) }), []);
  assert.deepEqual(wrongStates('plansessions', { planSessions: { sessions: [{ sessionId: 'a', title: 'A', state: 'open', item: null, startedAt: NOW }], total: 1 } }), []);
});

test('with no plan, or none left, each says which of the two it is', () => {
  const old = { archivedAt: '2026-12-01T00:00:00Z' };
  for (const [id, phases, text] of [
    ['plan', [], 'No plan yet'],
    ['phase', [], 'No plan yet'],
    ['phases', [], 'No plan yet'],
    ['plandone', [], 'Nothing finished yet'],
    ['phase', [donePhase('1')], 'Every phase is done'],
    ['phase', [phaseOf('1', [], old)], 'No active phase'],
    ['phases', [donePhase('1', old)], 'Every phase is done'],
  ])
    assert.deepEqual(viewWith(id, phases), { state: 'empty', text });
  assert.deepEqual(viewIn('plansessions', { planSessions: { sessions: [], total: 0 } }), { state: 'empty', text: 'No session started from the plan' });
});

test('the plan says how much of it is done, and what comes next', () => {
  const phases = [donePhase('1'), donePhase('2'), phaseOf('3', [], { title: 'Payments' })];
  assert.deepEqual(viewWith('plan', phases), {
    state: 'ready',
    body: { kind: 'bars', as: 'list', bars: [{ key: 'done', label: 'Done', share: 2 / 3, text: '66%', open: openPhase('3') }] },
    count: '2 of 3 phases',
    note: 'Next: Payments',
  });
  const all = viewWith('plan', [donePhase('1')]);
  assert.deepEqual([all.count, all.note, all.body.bars[0].text, all.body.bars[0].open], ['1 of 1 phase', 'Every phase is done', '100%', openPhase()]);
});

test('the items of the phase are ticked and started from here, and a phase with none left is closed', () => {
  const row = { icon: 'todo' };
  assert.deepEqual(viewWith('phase', [donePhase('1'), phaseOf('2', [itemOf('a'), closed('b')])]), {
    state: 'ready',
    count: '1 of 2 items',
    total: 2,
    body: {
      kind: 'rows',
      heading: 'Phase 2',
      rows: [
        { ...row, key: 'a', text: 'Item a', check: tick('a'), buttons: start('plan', 'a') },
        { ...row, key: 'b', text: 'Item b', check: tick('b', false) },
      ],
    },
  });
  const close = (text) => ({ key: 'close:2', icon: 'phase', text, check: tick('2') });
  assert.deepEqual(rowsOf(viewWith('phase', [phaseOf('2', [closed('b')])])).at(-1), close('Mark the phase as done'));
  const empty = viewWith('phase', [phaseOf('2')]);
  assert.deepEqual([rowsOf(empty), empty.count], [[close('No items yet: mark the phase as done')], undefined]);
  assert.deepEqual(rowsOf(viewWith('phase', [phaseOf('2', [], { id: undefined })])), [], 'one with no id cannot be closed');
});

test('a plan that is still in its files is shown, and nothing of it can be changed', () => {
  const items = [itemOf(undefined, { line: 7, text: 'Item a' }), itemOf('b', { done: true })];
  const rows = [
    { key: 'line:7', icon: 'todo', text: 'Item a' },
    { key: 'b', icon: 'check', tone: 'good', state: 'done', text: 'Item b' },
  ];
  const phase = viewWith('phase', [phaseOf('1', items)], [], inFiles);
  assert.deepEqual([rowsOf(phase), phase.note], [rows, 'Read only: still in plan-tracker.md']);
  const todos = viewWith('todos', [], items, inFiles);
  assert.deepEqual(todos, { state: 'ready', body: { kind: 'rows', rows: rows.slice(0, 1), none: 'No open todos' }, count: '1 open · 1 done', total: 1, note: 'Read only: still in todos.md' });
  assert.deepEqual(viewWith('todos', [], [itemOf('b', { done: true })], inFiles), { state: 'empty', text: 'No open todos' });
  assert.deepEqual(viewWith('quicktodo', [], items, inFiles), { state: 'ready', body: { kind: 'text', lines: [{ text: 'Read only: still in todos.md' }] }, count: '1 open' });
  assert.deepEqual(viewWith('todotrend', [], items, inFiles), { state: 'empty', text: 'No dates while it is in todos.md' });
  assert.equal(viewWith('phases', [phaseOf('1')], [], inFiles).note, 'Read only: still in plan-tracker.md');
  assert.deepEqual(viewWith('plandone', [phaseOf('1', items)], [], inFiles), { state: 'empty', text: 'No dates while it is in plan-tracker.md' });
  assert.equal(viewWith('plandone', [donePhase('1')], [], inFiles).note, 'Read only: still in plan-tracker.md');
});

test('every phase says how it is, with how many of its items are done', () => {
  const view = viewWith('phases', [donePhase('1'), phaseOf('2', [itemOf('a'), closed('b')]), phaseOf('3'), phaseOf(undefined, [], { line: 9, title: 'Phase 4' }), donePhase('0', { archivedAt: ago(DAY) })]);
  assert.deepEqual(rowsOf(view), [
    { key: '1', icon: 'check', tone: 'good', text: 'Phase 1', state: 'done', open: openPhase('1') },
    { key: '2', icon: 'phase', tone: 'busy', text: 'Phase 2', state: '1/2 active', open: openPhase('2') },
    { key: '3', icon: 'phase', tone: 'neutral', text: 'Phase 3', state: 'to do', open: openPhase('3') },
    { key: 'line:9', icon: 'phase', tone: 'neutral', text: 'Phase 4', state: 'to do', open: openPhase() },
  ]);
  assert.deepEqual([view.count, view.total], ['2 done, 1 active, 2 to do', 4]);
  assert.equal(viewWith('phases', [donePhase('1')]).count, '1 done');
});

test('a session started from the plan says from what, and how it is', () => {
  const of = (sessionId, state, rest = {}) => ({ sessionId, title: `Session ${sessionId}`, state, item: 'Fix the cart', startedAt: NOW - HOUR, ...rest });
  const view = viewIn('plansessions', { planSessions: { total: 9, sessions: [of('a', 'working'), of('b', 'waiting'), of('c', 'open', { item: null }), of('d', 'closed', { title: '', startedAt: NaN })] } });
  const row = (id, label, rest) => ({ key: id, icon: 'session', text: `Session ${id}`, detail: 'Fix the cart', meta: '1h', open: { op: 'open-session', id }, buttons: [{ label, action: { op: 'open-session', id } }], ...rest });
  const noItem = without(row('c', 'Open', { state: 'open' }), 'detail');
  const noTime = without(row('d', 'Open', { text: 'New session' }), 'meta');
  assert.deepEqual(rowsOf(view), [row('a', 'Open', { state: 'working', tone: 'busy' }), row('b', 'Answer', { state: 'needs you', tone: 'warn' }), noItem, noTime]);
  assert.deepEqual([view.count, view.total], ['1 working', 9]);
  // It is open for a phone of before, which knows no other word.
  assert.equal(rowsOf(viewIn('plansessions', { planSessions: { total: 1, sessions: [of('e', 'open', { isAwaiting: true })] } }))[0].state, 'awaiting');
  assert.equal(viewIn('plansessions', { planSessions: { total: 1, sessions: [of('c', 'open')] } }).count, undefined);
});

test('what was finished says by whom and when, the last first; what has no date comes after', () => {
  const phases = [phaseOf('1', [closed('a', { doneBy: 's1' }), closed('b', { doneAt: ago(3 * DAY), doneBy: 'gone' }), closed('c', { doneAt: undefined }), itemOf('d')], { done: true, doneAt: ago(HOUR) }), donePhase('2'), donePhase('0', { archivedAt: ago(DAY) })];
  const view = viewWith('plandone', phases, [], { closers: { s1: 'Fix the cart' } });
  const row = (key, ...[text, detail, meta, rest]) => ({ key, icon: 'check', tone: 'good', text, detail, lines: 1, meta, open: openPhase('1'), ...rest });
  assert.deepEqual(rowsOf(view), [
    row('phase:1', 'Phase: Phase 1', 'you', '1h', { icon: 'phase' }),
    row('item:a', 'Item a', 'Fix the cart', '1h'),
    row('item:b', 'Item b', 'a session', '3d'),
    { key: 'phase:2', icon: 'phase', tone: 'good', text: 'Phase: Phase 2', state: 'done', open: openPhase('2') },
    { key: 'phase:0', icon: 'phase', tone: 'good', text: 'Phase: Phase 0', state: 'done', open: openPhase('0') },
  ]);
  assert.deepEqual([view.count, view.total, view.note], ['2 this week', 5, undefined]);
});

test('few things finished are told with from when they are counted', () => {
  const since = { at: MONDAY - 50 * DAY, day: 'Nov 1' };
  const noteOf = (items, rest = {}) => viewWith('plandone', [phaseOf('1', items)], [], { weeks: weeksOf(8), since, ...rest }).note;
  const undated = closed('old', { doneAt: undefined });
  assert.equal(noteOf([closed('a'), undated]), 'Counting since Nov 1');
  assert.equal(noteOf([closed('a')]), undefined, 'there is nothing else');
  assert.equal(noteOf([closed('a'), closed('b'), closed('c'), undated]), undefined, 'enough of them');
  assert.equal(noteOf([closed('a'), undated], { since: { at: MONDAY - 90 * DAY, day: 'Sep 22' } }), undefined, 'all the weeks shown are counted');
  assert.equal(noteOf([closed('a'), undated], { weeks: [] }), undefined);
  assert.deepEqual(viewWith('plandone', [phaseOf('1', [undated])], [], { since }), { state: 'empty', text: 'Nothing finished since Nov 1' });
  assert.deepEqual(viewWith('plandone', [phaseOf('1', [undated])], [], { since: null }), { state: 'empty', text: 'Nothing finished yet' });
  assert.equal(viewWith('plandone', [donePhase(undefined, { line: 4 })], [], { weeks: [] }).body.rows[0].key, 'phase:4');
});

test('a long history is cut to what a card can hold, and all of it is counted', () => {
  const view = viewWith('plandone', [
    phaseOf(
      '1',
      Array.from({ length: 70 }, (_, index) => closed(String(index), { doneAt: ago((index + 1) * MINUTE) })),
    ),
  ]);
  assert.deepEqual([rowsOf(view).length, view.total, view.count], [50, 70, '70 this week']);
});

test('the todos have their field with none too, and are counted open and done', () => {
  assert.deepEqual(viewWith('todos', [], []), { state: 'ready', body: { kind: 'rows', rows: [], none: 'No open todos', addTodo: true }, total: 0 });
  const view = viewWith('todos', [], [itemOf('a'), itemOf('b', { done: true })]);
  assert.deepEqual(view, {
    state: 'ready',
    body: { kind: 'rows', none: 'No open todos', addTodo: true, rows: [{ key: 'a', icon: 'todo', text: 'Item a', check: tick('a'), buttons: start('todos', 'a') }] },
    count: '1 open · 1 done',
    total: 1,
  });
  assert.deepEqual(viewWith('quicktodo', [], [itemOf('a'), itemOf('b', { done: true })]), { state: 'ready', body: { kind: 'own' }, count: '1 open' });
});

test('the todos opened and closed stand week by week, eight at most, on one scale', () => {
  const inWeek = (weeks, days = 1) => new Date(MONDAY + (days - weeks * 7) * DAY).toISOString();
  const todos = [
    itemOf('a', { createdAt: inWeek(0) }),
    itemOf('b', { createdAt: inWeek(0) }),
    itemOf('c', { createdAt: inWeek(2), done: true, doneAt: inWeek(0) }),
    // Closed before the dates were kept, and one older than what is shown.
    itemOf('d', { createdAt: inWeek(1), done: true }),
    itemOf('e', { createdAt: inWeek(8) }),
    // From files, which do not say since when it is there.
    itemOf('f'),
  ];
  const view = viewWith('todotrend', [], todos, { weeks: weeksOf(9), since: { at: MONDAY - 200 * DAY, day: 'Jun 4' } });
  const { bars, ...body } = view.body;
  assert.deepEqual([body, view.count, view.note], [{ kind: 'bars', as: 'columns', series: ['Opened', 'Closed'] }, '4 open', undefined]);
  assert.deepEqual(
    bars.map(({ label, text, second }) => [label, text, second.text]),
    [
      ['Nov 2', '0', '0'],
      ['9', '0', '0'],
      ['16', '0', '0'],
      ['23', '0', '0'],
      ['30', '0', '0'],
      ['Dec 7', '1', '0'],
      ['14', '0', '0'],
      ['21', '2', '1'],
    ],
  );
  assert.deepEqual(bars.at(-1), { key: String(MONDAY), label: '21', share: 1, text: '2', second: { share: 0.5, text: '1' }, title: 'This week: 2 opened, 1 closed' });
  assert.equal(bars.at(-3).title, 'Week of Dec 7: 1 opened, 0 closed');
});

test('while the first weeks are not all counted, the trend says from when it is', () => {
  const since = { at: MONDAY - 3 * DAY, day: 'Dec 18' };
  const trend = (todos, rest = {}) => viewWith('todotrend', [], todos, { since, ...rest });
  const view = trend([itemOf('old', { createdAt: ago(30 * DAY) }), itemOf('a', { createdAt: ago(DAY) })]);
  assert.deepEqual([view.body.bars.map(({ text }) => text), view.note], [['0', '1'], 'Counting since Dec 18']);
  assert.deepEqual(trend([]), { state: 'empty', text: 'Nothing to count yet' });
  assert.deepEqual(trend([], { since: { at: MONDAY - 200 * DAY, day: 'Jun 4' } }), { state: 'empty', text: 'Nothing opened or closed for 8 weeks' });
  assert.deepEqual(trend([itemOf('a', { createdAt: ago(DAY) })], { since: null }), { state: 'empty', text: 'Nothing opened or closed for 8 weeks' });
  // The last week there is goes on until another comes.
  assert.equal(trend([itemOf('a', { createdAt: ago(DAY) })], { weeks: weeksOf(8).slice(0, -1) }).body.bars.at(-1).text, '1');
});
