// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be handed over tonight and what a window may ask (agents/night-choices.ts), and the queue that keeps it
// (agents/night-store.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { unattendedDatabase, nightItem } = require('./helpers/unattended-db');

const src = (name) => require(paths.file(`src/main/agents/${name}`));
const { handOverChoices, readHandOver, nightItems, nightBranch, nightPrompt, MOST_ITEMS, MOST_PARALLEL } = src('night-choices.ts');
const { NightStore } = src('night-store.ts');

const DAY = 24 * 60 * 60 * 1000;
const todo = (id, more = {}) => ({ id, text: `todo ${id}`, done: false, archivedAt: null, ...more });
const phase = (items, more = {}) => ({ title: 'Checkout', done: false, archivedAt: null, items, ...more });

test('only what is open can be handed over, and what the factory or the queue has is shown as taken', () => {
  const choices = handOverChoices(
    {
      todos: [todo('t1'), todo('t2', { done: true }), todo('t3', { archivedAt: '2026-01-01' }), todo('t4'), todo('t5')],
      phases: [
        phase([
          { id: 'i1', text: 'one', done: false },
          { id: 'i2', text: 'two', done: true },
          { id: 'i3', text: 'three', done: false },
        ]),
        phase([{ id: 'i4', text: 'x', done: false }], { done: true }),
        phase([{ id: 'i5', text: 'y', done: false }], { archivedAt: 'z' }),
      ],
    },
    { factory: new Set(['todo:t4', 'plan:i3']), queued: new Set(['t5']) },
  );
  assert.deepEqual(
    choices.map(({ kind, id, phase: title, taken }) => [kind, id, title, taken]),
    [
      ['todo', 't1', null, ''],
      ['todo', 't4', null, 'The software factory has it.'],
      ['todo', 't5', null, 'Already handed over.'],
      ['item', 'i1', 'Checkout', ''],
      ['item', 'i3', 'Checkout', 'The software factory has it.'],
    ],
  );
});

const now = 100 * DAY;
const request = (more = {}) => ({ projectId: 'shop', profileId: 'p1', entryIds: ['t1'], startAt: now, until: now + 1000, parallel: 1, ...more });

test('a request is read with its ids only, and its repository when it names one', () => {
  assert.deepEqual(readHandOver(request({ entryIds: ['t1', 7, null], extra: 'x' }), now), request());
  assert.deepEqual(readHandOver(request({ repository: '/work/api' }), now), request({ repository: '/work/api' }));
  assert.equal(readHandOver(request({ repository: '' }), now).repository, undefined);
  assert.equal(readHandOver(request({ repository: 3 }), now).repository, undefined);
});

const refused = [
  ['is nothing', undefined],
  ['has no project', request({ projectId: 3 })],
  ['has no agent', request({ profileId: null })],
  ['has no list', request({ entryIds: 't1' })],
  ['chooses nothing', request({ entryIds: [1] })],
  ['chooses too much', request({ entryIds: Array.from({ length: MOST_ITEMS + 1 }, (_, i) => `t${i}`) })],
  ['starts at no time', request({ startAt: -1 })],
  ['starts at half a millisecond', request({ startAt: now + 0.5 })],
  ['starts too far away', request({ startAt: now + 9 * DAY, until: now + 10 * DAY })],
  ['ends now', request({ until: now })],
  ['ends too far away', request({ until: now + 9 * DAY })],
  ['ends at its start', request({ startAt: now + 500, until: now + 500 })],
  ['runs none at once', request({ parallel: 0 })],
  ['runs too many at once', request({ parallel: MOST_PARALLEL + 1 })],
  ['says how many in words', request({ parallel: '2' })],
];
for (const [name, value] of refused) test(`a request that ${name} is refused`, () => assert.equal(readHandOver(value, now), null));

test('one row of one batch for each chosen entry that is free', () => {
  let next = 0;
  const choices = [
    { kind: 'todo', id: 't1', text: 'a', taken: '' },
    { kind: 'item', id: 'i1', text: 'b', taken: 'Already handed over.' },
    { kind: 'item', id: 'i2', text: 'c', taken: '' },
    { kind: 'todo', id: 't2', text: 'd', taken: '' },
  ];
  const rows = nightItems({ ...request({ entryIds: ['t1', 'i1', 'i2', 't1'], parallel: 2 }), repository: '/work/shop' }, choices, () => `id${next++}`);
  assert.deepEqual(
    rows.map((row) => [row.id, row.batchId, row.entryId, row.source, row.status, row.repository, row.parallel]),
    [
      ['id1', 'id0', 't1', 'todo', 'queued', '/work/shop', 2],
      ['id2', 'id0', 'i2', 'item', 'queued', '/work/shop', 2],
    ],
  );
});

test('a branch is made of the words of the item only, whatever it says, with the start of its id', () => {
  assert.equal(nightBranch({ text: '  Fix: the CART; rm -rf ~ $(x) ../..  ', id: 'abcdef123' }), 'night/fix-the-cart-rm-rf-x-abcdef');
  assert.equal(nightBranch({ text: '—— ??? ', id: 'abcdef123' }), 'night/task-abcdef');
  assert.equal(nightBranch({ text: 'x'.repeat(90), id: 'abcdef123' }), `night/${'x'.repeat(40)}-abcdef`);
});

test('the first message says what was handed over and that nothing is merged, pushed or opened', () => {
  const prompt = nightPrompt({ source: 'todo', text: 'Fix the cart' });
  assert.match(prompt, /^This todo was handed to you/);
  assert.match(prompt, /\n\nFix the cart\n\n/);
  assert.match(prompt, /Do not merge, do not push and do not open a pull request/);
  assert.match(nightPrompt({ source: 'item', text: 'x' }), /^This item of the plan/);
});

test('the queue is read by start time, and only what may change is changed', () => {
  const store = new NightStore(unattendedDatabase());
  store.add([nightItem({ id: 'late', startAt: 9 }), nightItem({ id: 'early', startAt: 1 })]);
  assert.deepEqual(
    store.list().map((item) => item.id),
    ['early', 'late'],
  );
  assert.equal(store.get('nobody'), null);
  store.change('early', { status: 'running', sessionId: 's', text: 'changed', projectId: 'other' });
  assert.deepEqual([store.get('early').status, store.get('early').text, store.get('early').projectId], ['running', 'Fix the cart', 'shop']);
  store.change('early', { text: 'only what may not change' });
  assert.equal(store.get('early').text, 'Fix the cart');
  store.rekey('s', 's2');
  assert.equal(store.get('early').sessionId, 's2');
});

test('what is over stays a week, and what waits or runs is never swept', () => {
  const store = new NightStore(unattendedDatabase());
  const week = 7 * DAY;
  store.add([
    nightItem({ id: 'queued', until: 1 }),
    nightItem({ id: 'running', status: 'running', until: 1 }),
    nightItem({ id: 'old', status: 'review', endedAt: 100, until: 1 }),
    nightItem({ id: 'fresh', status: 'failed', endedAt: 1000, until: 1 }),
    nightItem({ id: 'noEnd', status: 'missed', endedAt: null, until: 100 }),
  ]);
  store.sweep(week + 500);
  assert.deepEqual(
    store
      .list()
      .map((item) => item.id)
      .sort(),
    ['fresh', 'queued', 'running'],
  );
});
