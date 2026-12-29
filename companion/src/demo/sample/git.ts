// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Change, CommitInfo, GraphCommit } from '@axiboard/shared/remote/dto-git';

import { ago } from './projects';

// The made-up Git history of every demo repository: a few commits and two files not committed yet.

export const AUTHOR = { name: 'Alex Demo', email: 'alex@example.com' };

const SUBJECTS = ['feat: keep map tiles on the phone', 'fix: photos rotated twice', 'feat: share a note as a picture', 'test: cover the date helpers', 'chore: first version'];

const hashOf = (index: number) => `${'9f3a7c1'.slice(index)}${'0b2d4e6'.repeat(6)}`.slice(0, 40);

export function demoCommits(now: number): GraphCommit[] {
  return SUBJECTS.map((subject, index) => ({
    hash: hashOf(index),
    shortHash: hashOf(index).slice(0, 7),
    parents: index + 1 < SUBJECTS.length ? [hashOf(index + 1)] : [],
    authorName: AUTHOR.name,
    authorEmail: AUTHOR.email,
    authorDate: ago(now, 60 + index * 26 * 60),
    commitDate: ago(now, 60 + index * 26 * 60),
    subject,
    refs: index === 0 ? { heads: ['main'], remotes: [], tags: [] } : { heads: [], remotes: [], tags: index === 2 ? ['v2.0'] : [] },
    isHead: index === 0,
  }));
}

export const commitInfo = (commit: GraphCommit): CommitInfo => ({
  hash: commit.hash,
  shortHash: commit.shortHash,
  parents: commit.parents,
  authorName: commit.authorName,
  authorEmail: commit.authorEmail,
  authorDate: commit.authorDate,
  committerName: commit.authorName,
  committerEmail: commit.authorEmail,
  commitDate: commit.commitDate,
  subject: commit.subject,
  body: 'Sample commit of the demo.',
});

export const changes = (first: string, second: string): Change[] => [
  { path: first, status: 'modified', code: ' M', indexStatus: ' ', worktreeStatus: 'M', staged: false },
  { path: second, status: 'untracked', code: '??', indexStatus: '?', worktreeStatus: '?', staged: false },
];

export const OLD_TEXT = 'export function MapView({ trail }: Props) {\n  return <Map tiles={onlineTiles} route={trail.route} />;\n}\n';
export const NEW_TEXT = 'export function MapView({ trail, offline }: Props) {\n  const tiles = offline ? cachedTiles(trail.id) : onlineTiles;\n  return <Map tiles={tiles} route={trail.route} />;\n}\n';

export const diffOf = (path: string) =>
  [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,3 +1,4 @@',
    '-export function MapView({ trail }: Props) {',
    '-  return <Map tiles={onlineTiles} route={trail.route} />;',
    '+export function MapView({ trail, offline }: Props) {',
    '+  const tiles = offline ? cachedTiles(trail.id) : onlineTiles;',
    '+  return <Map tiles={tiles} route={trail.route} />;',
    ' }',
    '',
  ].join('\n');
