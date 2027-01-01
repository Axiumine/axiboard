// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the History open it with, and what they read of it.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { isRecord } from '@axiboard/shared/is-record';
import assert from 'node:assert/strict';
import type { Answers, FakeLinkOptions } from '../support/fake-link';
import { commit, graphData, hashOf, keys, open, repository, type Opened } from './git-fixtures';

export const REFS = {
  heads: [
    { name: 'main', hash: hashOf('merge'), isHead: true, upstream: 'origin/main' },
    { name: 'feat', hash: hashOf('feat'), isHead: false, upstream: null },
  ],
  remotes: [{ remote: 'origin', name: 'main' }],
  tags: [{ name: 'v1' }, { name: 'v2' }],
};

export const DETAIL = {
  ok: true,
  commit: { ...commit('merge', ['main', 'feat']), committerName: 'Bo', committerEmail: 'bo@example.com', body: 'Why **it** was done' },
  files: [
    { path: 'src/a.ts', oldPath: null, status: 'modified', insertions: 2, deletions: 1 },
    { path: 'src/gone.ts', oldPath: null, status: 'deleted', insertions: 0, deletions: 3 },
  ],
};

/** Each repository's settings, which keep what is written to them. */
export function settingsOf(first: RepoConfig = {}) {
  const kept = new Map<unknown, RepoConfig>();
  const of = (folder: unknown): RepoConfig => kept.get(folder) ?? first;
  return {
    'get-git-graph-repo-config': (_id: unknown, folder: unknown) => ({ config: of(folder) }),
    'set-git-graph-repo-config': (_id: unknown, folder: unknown, patch: RepoConfig) => {
      kept.set(folder, { ...of(folder), ...patch });
      return { ok: true };
    },
  };
}

export const answers = (extra: Answers = {}, repos = [repository()]): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: repos },
  'get-project-git-graph': graphData({ refs: REFS }),
  ...settingsOf(),
  'get-git-graph-global-preferences': {},
  'get-git-graph-remotes': { remotes: [{ name: 'origin' }] },
  'get-git-graph-commit-detail': DETAIL,
  'get-git-graph-file-diff-between': { ok: true, oldContent: 'a\n', newContent: 'b\n' },
  'get-git-graph-file-at-revision': { ok: true, content: 'whole text' },
  'run-git-graph-action': { ok: true },
  ...extra,
});

export const view = (extra: Answers = {}, options: FakeLinkOptions = {}, repos = [repository()]): Promise<Opened> => open('git.graph', answers(extra, repos), options);

/** The rows: the uncommitted changes, the stash, then the commits merge, feat, main and root. */
export const STASH = 1;
export const MERGE = 2;
export const ROOT = 5;
export const down = (count: number): string[] => Array.from({ length: count }, () => 'down');

export const cursorOn = (screen: string, text: string): boolean => screen.split('\n').some((line) => line.includes('›') && line.includes(text));

/** One option of the last read of the history. */
export function asked(opened: Opened, name: string): unknown {
  const options = opened.link.callsOf('get-project-git-graph').at(-1)?.[2];
  assert.ok(isRecord(options));
  return options[name];
}
export const branchesAsked = (opened: Opened): unknown => asked(opened, 'branches');
export const tagsAsked = (opened: Opened): unknown => asked(opened, 'tags');
export const written = (opened: Opened): unknown[] => opened.link.callsOf('set-git-graph-repo-config').map((call) => call[2]);

/** Picks an entry of the dialog on screen. */
export async function choose(opened: Opened, title: string): Promise<string> {
  await opened.type(title);
  return keys(opened, 'return');
}
