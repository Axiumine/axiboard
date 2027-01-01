// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const refs = require('../shared/src/git-graph-refs.ts');

const remotes = [
  { remote: 'origin', name: 'main' },
  { remote: 'fork', name: 'main' },
];

describe('the names of the Branches list', () => {
  it('leaves out the remotes a repository hides', () => {
    expect(refs.visibleRemotes(remotes, { fork: false })).toEqual([remotes[0]]);
    expect(refs.visibleRemotes(remotes)).toEqual(remotes);
    expect(refs.visibleRemotes(null, null)).toEqual([]);
    expect(refs.visibleRemotes([{ name: 'up' }], { up: false })).toEqual([]);
  });

  it('names local and remote branches', () => {
    expect(refs.branchKeys([{ name: 'dev' }], remotes)).toEqual(['dev', 'origin/main', 'fork/main']);
  });

  it('sorts in natural order, both ways, without changing what it is given', () => {
    const names = ['v1.10', 'v1.9', 'B', 'a'];
    expect(refs.sortedRefNames(names, 1)).toEqual(['a', 'B', 'v1.9', 'v1.10']);
    expect(refs.sortedRefNames(names, -1)).toEqual(['v1.10', 'v1.9', 'B', 'a']);
    expect(names[0]).toBe('v1.10');
  });

  it("takes every name as 'all', but names the tags while no branch is selected", () => {
    expect(refs.everySelected('all', 'branches', ['a'])).toBe('all');
    expect(refs.everySelected([], 'tags', ['v1'])).toEqual(['v1']);
    expect(refs.everySelected(['a'], 'tags', ['v1'])).toBe('all');
    expect(refs.everySelected('all', 'tags', ['v1'])).toBe('all');
    expect(refs.everySelected([], 'branches', ['a'])).toBe('all');
  });
});

describe('what a repository opens with', () => {
  it('is the branches its settings name, else the checked-out one when asked, else nothing', () => {
    expect(refs.openingSelection({ onLoadShowSpecificBranches: ['a'], onLoadShowCheckedOutBranch: true }, 'b')).toEqual(['a']);
    expect(refs.openingSelection({ onLoadShowSpecificBranches: [], onLoadShowCheckedOutBranch: true }, 'b')).toEqual(['b']);
    expect(refs.openingSelection({ onLoadShowCheckedOutBranch: true }, null)).toBeNull();
    expect(refs.openingSelection({}, 'b')).toBeNull();
  });
});

describe("the Branches button's text", () => {
  it('counts what is selected of one repository', () => {
    expect(refs.singleRefsLabel('all', 'all')).toBe('Show All');
    expect(refs.singleRefsLabel([], 'all')).toBe('None');
    expect(refs.singleRefsLabel(['a'], ['v1'])).toBe('1 branch · 1 tag');
    expect(refs.singleRefsLabel(['a', 'b'], ['v1', 'v2'])).toBe('2 branches · 2 tags');
  });

  it('counts over several repositories', () => {
    const all = { branches: 'all', tags: 'all', all: 3 };
    expect(refs.multiRefsLabel([all, all], 2)).toBe('Show All');
    expect(refs.multiRefsLabel([all, { branches: ['a'], tags: 'all', all: 0 }], 2)).toBe('4 branches · 2 repos');
    expect(refs.multiRefsLabel([all, { branches: 'all', tags: ['v1'], all: 1 }], 2)).toBe('Show All · 1 tag');
    expect(refs.multiRefsLabel([], 0)).toBe('Show All');
  });

  it('says every branch, or what was picked', () => {
    expect(refs.branchesButtonText('Show All')).toBe('All branches');
    expect(refs.branchesButtonText('None')).toBe('Branches: None');
  });
});
