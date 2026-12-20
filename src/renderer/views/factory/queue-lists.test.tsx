// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { inOrder, moveKey, orderedKeys, sourceOf, titleOf } from '../../../../shared/src/factory-queue-lists';
import type { Lists } from './queue-lists';
import { itemOf } from './panels.scenarios';

describe('inOrder', () => {
  test('puts the keys the user ordered first, in their order, and the rest after, as they were', () => {
    expect(inOrder(['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
    expect(inOrder(['a', 'b', 'c'], ['c', 'a'])).toEqual(['c', 'a', 'b']);
  });

  test('forgets a key that is no longer picked', () => {
    expect(inOrder(['a', 'b'], ['x', 'b', 'a'])).toEqual(['b', 'a']);
  });
});

describe('moveKey', () => {
  test('moves a key one place', () => {
    expect(moveKey(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveKey(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
  });

  test('leaves the order when the key cannot move that way, or is not there', () => {
    expect(moveKey(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(moveKey(['a', 'b'], 'b', 1)).toEqual(['a', 'b']);
    expect(moveKey(['a', 'b'], 'z', 1)).toEqual(['a', 'b']);
  });
});

describe('titleOf', () => {
  const lists: Lists = {
    plan: { status: 'ready', items: [itemOf({ source: 'plan', key: 'plan:a', title: 'Add export' })] },
    todo: { status: 'loading' },
    issue: { status: 'error', error: 'offline' },
  };

  test('is the title of an item read, or the key', () => {
    expect(titleOf(lists, 'plan:a')).toBe('Add export');
    expect(titleOf(lists, 'todo:1')).toBe('todo:1');
    expect(titleOf({}, 'issue:3')).toBe('issue:3');
  });
});

describe('orderedKeys', () => {
  const lists: Lists = {
    plan: { status: 'ready', items: [itemOf({ source: 'plan', key: 'plan:a' }), itemOf({ source: 'plan', key: 'plan:b' })] },
    todo: { status: 'loading' },
    issue: { status: 'ready', items: [itemOf({ source: 'issue', key: 'issue:3' })] },
  };

  test('are the picked keys that an item of a list read has, in the order of the sources', () => {
    expect(orderedKeys(lists, new Set(['issue:3', 'plan:b', 'plan:a']))).toEqual(['plan:a', 'plan:b', 'issue:3']);
  });

  test('leave out a mark of an item that is gone, and of a list not read yet', () => {
    expect(orderedKeys(lists, new Set(['plan:gone', 'todo:1', 'plan:b']))).toEqual(['plan:b']);
  });
});

describe('sourceOf', () => {
  test('is the source of a key, or nothing', () => {
    expect(sourceOf('plan:7')).toBe('plan');
    expect(sourceOf('issue:7')).toBe('issue');
    expect(sourceOf('other:7')).toBeUndefined();
  });
});
