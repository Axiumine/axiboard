// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { branchesLabel, findRows, toggledBranch } from '../history-find';
import type { RepoRow } from '../multi-history';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const row = (hash: string, over: Partial<RepoRow> = {}) => ({ hash, shortHash: hash.slice(0, 7), subject: 'Lower the default', authorName: 'Ada', kind: 'commit', ...over }) as RepoRow;

describe('Find in the history', () => {
  const rows = [row('aaaaaaa1'), row('bbbbbbb2', { subject: 'Release', refs: { heads: ['feature/tiers'], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1.0.0'] } })];

  it('looks in the subject, the author, the hash and the refs', () => {
    expect(findRows(rows, 'release')).toEqual(['bbbbbbb2']);
    expect(findRows(rows, 'aaaa')).toEqual(['aaaaaaa1']);
    expect(findRows(rows, 'origin/main')).toEqual(['bbbbbbb2']);
    expect(findRows(rows, 'ada')).toEqual(['aaaaaaa1', 'bbbbbbb2']);
    expect(findRows(rows, '  ')).toEqual([]);
  });
});

describe('the branches shown', () => {
  it('is every branch again when none is ticked', () => {
    expect(toggledBranch('all', 'main')).toEqual(['main']);
    expect(toggledBranch(['main'], 'dev')).toEqual(['main', 'dev']);
    expect(toggledBranch(['main'], 'main')).toBe('all');
    expect(branchesLabel('all')).toBe('All branches');
    expect(branchesLabel(['main'])).toBe('main');
    expect(branchesLabel(['main', 'dev'])).toBe('2 branches');
  });
});

describe('what a record copies', () => {
  it('copies its hash or its subject, and nothing of the working tree', () => {
    const { copyOptions } = jest.requireActual<typeof import('../copy-options')>('../copy-options');
    const clipboard = jest.requireMock<typeof import('expo-clipboard')>('expo-clipboard');
    const commit = { kind: 'commit' as const, hash: 'abc123', shortHash: 'abc123', subject: 'Release', parents: [], authorName: '', authorEmail: '', authorDate: '', commitDate: '' };
    const options = copyOptions(commit, [commit]);
    expect(options.map((option) => option.label)).toEqual(['Copy commit hash', 'Copy subject']);
    options.forEach((option) => option.onPress());
    expect(clipboard.setStringAsync).toHaveBeenNthCalledWith(1, 'abc123');
    expect(clipboard.setStringAsync).toHaveBeenNthCalledWith(2, 'Release');
    const tip = { ...commit, refs: { heads: ['main'], remotes: [], tags: [] } };
    const named = copyOptions(tip, [tip], 'main');
    expect(named.map((option) => option.label)).toEqual(['Copy Branch Name', 'Copy commit hash', 'Copy subject']);
    named[0]!.onPress();
    expect(clipboard.setStringAsync).toHaveBeenLastCalledWith('main');
    expect(copyOptions({ ...commit, kind: 'uncommitted' }, [])).toEqual([]);
  });
});
