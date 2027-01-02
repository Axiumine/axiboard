// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phases and todos of a plan that are in use, and the change that moves one of them a place (shared/src/plan-entries.ts).
const srcPaths = require('../testing/paths');
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const { active, archived, hasActive, moveOp } = require(srcPaths.file('shared/src/plan-entries'));

const entry = (id, archivedAt = null) => ({ id, archivedAt });

describe('what is in use', () => {
  const list = [entry('a'), entry('b', '2026-01-01'), entry('c', '2026-01-02'), entry('d', '2026-01-02')];

  test('the archive is apart, the last archived first', () => {
    assert.deepEqual(
      active(list).map(({ id }) => id),
      ['a'],
    );
    assert.deepEqual(
      archived(list).map(({ id }) => id),
      ['d', 'c', 'b'],
    );
    assert.deepEqual([active(undefined), archived(undefined)], [[], []]);
  });

  test('an item of an archived phase is not active', () => {
    const plan = {
      plan: {
        phases: [
          { ...entry('p'), items: [entry('i')] },
          { ...entry('q', '2026-01-01'), items: [entry('j')] },
        ],
      },
      todos: [entry('t')],
    };
    assert.deepEqual(
      ['p', 'i', 't', 'q', 'j'].map((id) => hasActive(plan, id)),
      [true, true, true, false, false],
    );
    assert.equal(hasActive({}, 'p'), false);
  });
});

describe('moving an entry one place', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  test('up: after the one two places before it, or first', () => {
    assert.deepEqual(moveOp(list, 2, -1), { op: 'move', id: 'c', after: 'a' });
    assert.deepEqual(moveOp(list, 1, -1), { op: 'move', id: 'b', after: null });
    assert.equal(moveOp(list, 0, -1), null);
    assert.deepEqual(moveOp([{}, { id: 'b' }, { id: 'c' }], 2, -1), { op: 'move', id: 'c', after: null });
  });

  test('down: after the next one', () => {
    assert.deepEqual(moveOp(list, 0, 1), { op: 'move', id: 'a', after: 'b' });
    assert.equal(moveOp(list, 2, 1), null);
  });

  test('one with no id, or past the list, does not move', () => {
    assert.equal(moveOp([{}], 0, 1), null);
    assert.equal(moveOp(list, 9, -1), null);
    assert.equal(moveOp(list, -1, 1), null);
  });
});
