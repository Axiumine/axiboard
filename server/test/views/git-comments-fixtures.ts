// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up diffs and comments for the tests of the comments on a diff.
import type { KeptComment } from '@axiboard/shared/diff-comment-store';
import { storeOf } from '../../src/views/git/comments-data';
import { repository } from './git-fixtures';
import type { Answers } from '../support/fake-link';

export const REPO = '/work/app';

const HEAD = 'diff --git a/src/b.ts b/src/b.ts\n--- a/src/b.ts\n+++ b/src/b.ts\n';

/** Two hunks: the lines of the first are 4 to 7 of the text, those of the second 9 to 11. */
export const TWO_HUNKS = `${HEAD}@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n@@ -10,1 +10,3 @@\n ten\n+eleven\n+twelve\n`;

export const kept = (id: string, extra: Partial<KeptComment> = {}): KeptComment => ({ id, repo: REPO, path: 'src/b.ts', where: 'unstaged', old: null, new: [2, 2], code: '+TWO', more: 0, before: 'two', after: 'three', text: `words of ${id}`, at: 1, ...extra });

/** Keeps comments of a project before a view is drawn. */
export function keep(projectId: string, ...comments: KeptComment[]): void {
  const { store } = storeOf('', projectId);
  for (const comment of comments) store.save(comment);
}

export const keptIn = (projectId: string): readonly KeptComment[] => storeOf('', projectId).store.list();

export const SESSION = { sessionId: 's1', title: 'Fix the cart', cli: 'claude', isHere: true, state: 'idle' };

/** What the engine answers for a repository with the unstaged src/b.ts. */
export const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-project-git-diff': { ok: true, diff: TWO_HUNKS, diffId: 'd'.repeat(40) },
  ...extra,
});
