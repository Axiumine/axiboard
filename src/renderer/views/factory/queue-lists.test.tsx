// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import {
  DEFAULT_FOLDER,
  EMPTY,
  FILTER_PLACEHOLDER,
  FOLDER_LABEL,
  ISSUE_FOLDER_HINT,
  JOB_TITLE,
  LEVEL_FIELD,
  LOADING,
  NO_MATCH,
  OUTSIDE_AUTHOR,
  TAB_LABELS,
  TRUST_BUTTON,
  TRY_AGAIN,
  canTrust,
  fromOutside,
  inOrder,
  issueFolderHint,
  issueMeta,
  labeledByText,
  levelsUpTo,
  matching,
  moveKey,
  orderedKeys,
  queueTitle,
  runLabel,
  sourceOf,
  titleOf,
  toggled,
  trustQuestion,
  untrustedLabeler,
} from '../../../../shared/src/factory-queue-lists';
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

describe('the words of the picker', () => {
  test("are the desktop dialog's", () => {
    expect(TAB_LABELS).toEqual({ plan: 'Plan', todo: 'Todos', issue: 'Issues' });
    expect([FILTER_PLACEHOLDER, NO_MATCH, FOLDER_LABEL, DEFAULT_FOLDER, LEVEL_FIELD, LOADING, TRY_AGAIN]).toEqual(['Filter by title', 'Nothing matches the filter.', 'Folder', 'Default folder', 'Level for this run', 'Loading...', 'Try again']);
    expect(EMPTY.issue).toBe('No open issues with the factory label.');
    expect([queueTitle(false), queueTitle(true), runLabel(false, 3), runLabel(true, 1)]).toEqual(['Run the queue', 'Run one item', 'Run 3', 'Run']);
  });

  test("a run goes no further than the project's level", () => {
    expect(levelsUpTo('spec')).toEqual(['spec']);
    expect(levelsUpTo('pr')).toEqual(['spec', 'pr']);
    expect(levelsUpTo('merge')).toEqual(['spec', 'pr', 'merge']);
  });

  test('an issue is built in the default folder', () => {
    expect(issueFolderHint('', ['issue:3'])).toBeNull();
    expect(issueFolderHint('/work/app', ['plan:3'])).toBeNull();
    expect(issueFolderHint('/work/app', ['plan:3', 'issue:3'])).toBe(ISSUE_FOLDER_HINT);
  });
});

describe('the rows of the picker', () => {
  const provenance = (patch = {}) => ({ trusted: false, ...patch });

  test('say who labeled an issue the autopilot may not start', () => {
    expect(untrustedLabeler({ provenance: provenance({ labeledBy: 'sentry[bot]' }) })).toBe('sentry[bot]');
    expect(untrustedLabeler({ provenance: provenance() })).toBeNull();
    expect(untrustedLabeler({ provenance: provenance({ labeledBy: 'sentry[bot]', trusted: true }) })).toBeNull();
    expect(labeledByText('x')).toBe('Labeled by x');
    expect([TRUST_BUTTON, OUTSIDE_AUTHOR, JOB_TITLE]).toEqual(['Trust this bot', 'outside author', 'This item already has a job']);
  });

  test('tell an author from outside', () => {
    expect(fromOutside({ provenance: provenance({ authorAssociation: 'NONE' }) })).toBe(true);
    expect(fromOutside({ provenance: provenance() })).toBe(true);
    expect(fromOutside({ provenance: provenance({ authorAssociation: 'MEMBER' }) })).toBe(false);
    expect(fromOutside({ provenance: provenance({ authorAssociation: 'NONE', trusted: true }) })).toBe(false);
  });

  test('trust only a bot, after the question', () => {
    expect(canTrust('sentry[bot]')).toBe(true);
    expect(canTrust('someone')).toBe(false);
    expect(trustQuestion('sentry[bot]')).toBe('Trust sentry[bot]? From now on an issue it labels starts by itself, at the levels that start work alone.');
  });

  test('an issue has its number and its author', () => {
    expect(issueMeta({ id: '12', provenance: provenance({ author: 'ann' }) })).toBe('#12 · @ann');
    expect(issueMeta({ id: '12', provenance: provenance() })).toBe('#12');
  });

  test('a radio holds one pick and a box toggles', () => {
    expect([...toggled(new Set(['a']), 'b', true)]).toEqual(['b']);
    expect([...toggled(new Set(['a']), 'a', true)]).toEqual(['a']);
    expect([...toggled(new Set(['a']), 'b', false)]).toEqual(['a', 'b']);
    expect([...toggled(new Set(['a', 'b']), 'a', false)]).toEqual(['b']);
  });

  test('the filter matches the title, whatever the case', () => {
    const items = [
      { key: 'a', title: 'Export CSV' },
      { key: 'b', title: 'Fix login' },
    ];
    expect(matching(items, ' csv ').map((item) => item.key)).toEqual(['a']);
    expect(matching(items, '')).toHaveLength(2);
    expect(matching(items, 'zzz')).toEqual([]);
  });
});
