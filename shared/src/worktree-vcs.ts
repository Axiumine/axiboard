// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Worktrees view says and offers of Mercurial's shares, which it draws as it does Git's worktrees.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

/** Mercurial has no locks, and knows no upstream to count unpushed commits against. */
const HG_NO_FILTERS: ReadonlySet<string> = new Set(['unpushed', 'locked']);

/** The words of the New worktree dialog. Mercurial has no remote branches to check out. */
function wtCreateWords(hg: boolean): { modes: [string, string][]; name: string; pick: string; tab: string } {
  if (hg) {
    return {
      modes: [
        ['new', 'New bookmark'],
        ['existing', 'Existing bookmark'],
        ['detached', 'Detached'],
      ],
      name: 'Bookmark name',
      pick: 'Bookmark',
      tab: 'Mercurial',
    };
  }
  const modes: [string, string][] = [
    ['new', 'New branch'],
    ['existing', 'Existing branch'],
    ['remote', 'Remote branch'],
    ['detached', 'Detached'],
  ];
  return { modes, name: 'Branch name', pick: 'Branch', tab: 'Git' };
}

export { HG_NO_FILTERS, wtCreateWords };
