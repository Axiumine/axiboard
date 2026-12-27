// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it } from 'vitest';
import { hgDialog, hgMenu } from './vcs-words';

afterEach(() => {
  delete document.documentElement.dataset['vcs'];
});

const menu = [{ label: 'Cherry Pick…' }, { label: 'Pop Stash…' }, { sep: true }, { label: 'Create Branch from Stash…' }, { label: 'Checkout Revert-me' }, null];

describe('the words of the Mercurial tab', () => {
  it('leaves the Git tab as it is', () => {
    expect(hgMenu(menu)).toBe(menu);
    const options = { title: 'Drop Stash' };
    expect(hgDialog(options)).toBe(options);
  });

  it('names what Mercurial calls otherwise, and no branch', () => {
    document.documentElement.dataset['vcs'] = 'hg';
    expect(hgMenu(menu).map((item) => (item ? item.label : item))).toEqual(['Graft…', 'Unshelve…', undefined, 'Create Branch from Shelve…', 'Checkout Revert-me', null]);
    expect(hgDialog({ title: 'Revert Commit abc', primaryLabel: 'Revert' })).toEqual({ title: 'Backout Commit abc', primaryLabel: 'Backout' });
    expect(hgDialog({ title: 'Stash uncommitted changes' })).toEqual({ title: 'Shelve uncommitted changes' });
  });
});
