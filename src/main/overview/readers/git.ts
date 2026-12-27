// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project's repositories are like: what is not committed in each folder, the latest commits of each repository,
// and how many commits a day had. repo-parts.ts reads them, each by itself, and has them watched.
import type { CommitRef, DayCount, DaysSource, GitSource, GitState, GraphCommit, GraphSource } from '../../../../shared/src/overview/sources-git';
import { createCounter, gitDays, hgDays } from '../commit-days';
import { EVERY_BRANCH, readGit, type Within } from '../git-read';
import { readGitState } from '../git-state';
import { MERCURIAL_MISSING, toldByHg } from '../hg-read';
import type { SourceReader } from '../reading';
import { readParts, type PartRead } from '../repo-parts';

/** While a repository is watched nothing changes in it without a word: this is for what a watch may miss. */
const WATCHED_MS = 5 * 60_000;
/** The app sees every edit of a file only where the system watches a tree; elsewhere it is read again each minute. */
export const filesMsOn = (platform: NodeJS.Platform): number => (['darwin', 'win32'].includes(platform) ? WATCHED_MS : 60_000);
export const FILES_MS = filesMsOn(process.platform);

export const NO_REPOSITORIES = 'No repositories';

export const gitReader: SourceReader<GitSource, 'heavy'> = {
  kind: 'heavy',
  maxAge: FILES_MS,
  events: [],
  watches: 'files',
  read: (_project, tools) =>
    readParts<GitState>(tools, {
      none: NO_REPOSITORIES,
      services: { git: { isByCheckout: true, signIn: '', read: async ({ key }, _ask, within) => ({ items: [await readGitState(key, within)], total: 1 }) } },
    }),
};

/** More than the ten or so a widget draws, so that the lines have where to go. */
const COMMITS = 40;

const KINDS: readonly [string, CommitRef['kind']][] = [
  ['refs/heads/', 'branch'],
  ['refs/remotes/', 'remote'],
  ['tag: refs/tags/', 'tag'],
  ['HEAD -> refs/heads/', 'head'],
];

function refOf(text: string): CommitRef | null {
  if (text === 'HEAD') return { kind: 'head', name: 'HEAD' };
  const [start, kind] = KINDS.find(([prefix]) => text.startsWith(prefix)) ?? [];
  // A remote's HEAD only says which of its branches is the first.
  if (start === undefined || kind === undefined || (kind === 'remote' && text.endsWith('/HEAD'))) return null;
  return { kind, name: text.slice(start.length) };
}

/** A record of `--format=%H%n%P%n%an%n%at%n%D%n%s`: none of these has a line of its own inside. */
export function commitOf(record: string): GraphCommit {
  const [hash = '', parents = '', author = '', at = '', refs = '', ...subject] = record.split('\n');
  return {
    hash,
    author,
    subject: subject.join(' '),
    parents: parents.split(' ').filter(Boolean),
    at: Number(at) * 1000,
    refs: refs
      .split(', ')
      .map(refOf)
      .filter((ref) => ref !== null),
  };
}

async function commitsOf(dir: string, within: Within): Promise<PartRead<GraphCommit>> {
  const args = ['log', '-z', '--date-order', `--max-count=${COMMITS}`, '--decorate=full', '--format=%H%n%P%n%an%n%at%n%D%n%s', ...EVERY_BRANCH];
  const items = (await within(() => readGit(dir, args))).split('\0').filter(Boolean).map(commitOf);
  return { items, total: items.length };
}

export const graphReader: SourceReader<GraphSource, 'heavy'> = {
  kind: 'heavy',
  maxAge: WATCHED_MS,
  events: [],
  watches: 'commits',
  read: (_project, tools) =>
    readParts<GraphCommit>(tools, {
      none: NO_REPOSITORIES,
      services: { git: { signIn: '', read: ({ path }, _ask, within) => commitsOf(path, within) } },
    }),
};

export const daysReader: SourceReader<DaysSource, 'heavy'> = {
  kind: 'heavy',
  maxAge: WATCHED_MS,
  events: [],
  watches: 'commits',
  async read(_project, tools) {
    const counter = createCounter(tools.now());
    const { from, today } = counter;
    // A repository that cannot be read keeps no earlier days: another may have the same commits, and count them now.
    const answer = await readParts<DayCount>(
      { ...tools, last: null },
      {
        none: NO_REPOSITORIES,
        services: {
          git: { signIn: '', read: ({ path }, _ask, within) => gitDays(path, counter, within) },
          hg: { signIn: MERCURIAL_MISSING, read: ({ path }, _ask, within) => toldByHg(() => hgDays(path, counter, within)) },
        },
      },
    );
    return 'value' in answer ? { ...answer, value: { ...answer.value, from, today } } : answer;
  },
};
