// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { branchNeighbor, isMutedMerge, nonAncestors, pairedRemote } = require('../shared/src/git-graph-rows.ts');
const { initialLimit } = require('../shared/src/git-multi-history.ts');

// m is a merge of a (its branch) and b.
const rows = [{ hash: 'm' }, { hash: 'b' }, { hash: 'a' }, { hash: 'r' }];
const edge = (parentHash, style) => ({ parentHash, style });
const layout = [{ edges: [edge('a', 'same-lane'), edge('b', 'merge-in')] }, { edges: [edge('r', 'branch-out')] }, { edges: [edge('r', 'same-lane')] }];
const walk = { rows, layout };

describe('branchNeighbor', () => {
  it('follows the branch down to the parent and up to the child', () => {
    expect(branchNeighbor(walk, 'm', 1, false)).toBe('a');
    expect(branchNeighbor(walk, 'a', -1, false)).toBe('m');
    expect(branchNeighbor(walk, 'r', -1, false)).toBe('a');
  });

  it('goes across a fork or a merge when asked', () => {
    expect(branchNeighbor(walk, 'm', 1, true)).toBe('b');
    expect(branchNeighbor(walk, 'b', -1, true)).toBe('m');
    expect(branchNeighbor(walk, 'r', -1, true)).toBe('b');
  });

  it('is null where there is none, for a row with no layout and for a hash that is not there', () => {
    expect(branchNeighbor(walk, 'r', 1, false)).toBeNull();
    expect(branchNeighbor(walk, 'm', -1, false)).toBeNull();
    expect(branchNeighbor(walk, 'zz', 1, false)).toBeNull();
  });
});

describe('isMutedMerge', () => {
  it('is a merge commit unless the setting says not to', () => {
    expect(isMutedMerge({ parents: ['a', 'b'] }, undefined)).toBe(true);
    expect(isMutedMerge({ parents: ['a', 'b'] }, false)).toBe(false);
    expect(isMutedMerge({ parents: ['a'] }, true)).toBe(false);
    expect(isMutedMerge({}, true)).toBe(false);
    expect(isMutedMerge({ parents: ['a', 'b'], kind: 'stash' }, true)).toBe(false);
    expect(isMutedMerge({ parents: ['a', 'b'], kind: 'uncommitted' }, true)).toBe(false);
  });
});

describe('nonAncestors', () => {
  const commit = (hash, parents, extra = {}) => ({ hash, parents, folder: 'one', kind: 'commit', ...extra });

  it('is every commit HEAD does not reach, but no stash', () => {
    const history = [commit('side', ['base']), commit('head', ['mid', 'base'], { isHead: true }), commit('stash', ['side'], { kind: 'stash' }), commit('mid', ['base']), commit('base', ['older'])];
    expect([...nonAncestors(history)]).toEqual(['side']);
  });

  it('mutes nothing of a repository whose HEAD is not loaded', () => {
    const history = [commit('head', [], { isHead: true }), commit('other', [], { folder: 'two' })];
    expect([...nonAncestors(history)]).toEqual([]);
  });
});

describe('pairedRemote', () => {
  const remotes = [
    { remote: 'origin', name: 'main' },
    { remote: 'fork', name: 'main' },
  ];

  it('is the first remote branch of the name that no label took', () => {
    expect(pairedRemote(remotes, 'main', new Set())).toBe(remotes[0]);
    expect(pairedRemote(remotes, 'main', new Set(['origin/main']))).toBe(remotes[1]);
    expect(pairedRemote(remotes, 'dev', new Set())).toBeUndefined();
  });
});

describe('initialLimit with the page of the settings', () => {
  it('asks one folder for the whole page, and several for a share of it', () => {
    expect(initialLimit(1, 50)).toBe(50);
    expect(initialLimit(2, 1000)).toBe(500);
    expect(initialLimit(4, 100)).toBe(100);
  });
});
