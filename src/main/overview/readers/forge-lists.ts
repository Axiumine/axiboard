// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open issues of the project's repositories, as their tabs list them, and the open pull requests that change the same
// files: one read for each repository, which compares all of them with each other.
import { oneLine } from '../../../../shared/src/overview/plain-text';
import type { ForgeService, IssueItem, IssuesSource, OverlapItem, OverlapsSource } from '../../../../shared/src/overview/sources-forge';
import { defaultFilter } from '../../../../shared/src/gitlab-issue-filter';
import { DEFAULT_QUERY } from '../../../../shared/src/issue-query';
import { overlapPairs, type ChangedFiles } from '../../../common/pr-overlap';
import type { OpenFiles } from '../../open-pull-files';
import type { MineIssue } from '../../pull-requests-mine';
import { CHOSEN_REMOTE, listIn, partsOf, SourceError, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';
import { readParts, type PartRead } from '../repo-parts';
import { countIn, NO_FORGE, timeIn } from './forge';
import { issueItem } from './forge-mine';

type Ask = ReadTools['ask'];

/** An issue of a tab's list, GitHub's or GitLab's. */
interface ListedIssue extends Omit<MineIssue, 'labels'> {
  labels: { name: string }[];
}
/** The list itself, with what both services count. */
interface IssueList {
  items: ListedIssue[];
  openCount: number | null;
  totalCount: number | null;
}

/** What the tab opens with, so that one answer does for both. */
const ISSUE_LISTS: Readonly<Record<ForgeService, { channel: string; opts: object }>> = {
  github: { channel: 'get-issues', opts: { query: DEFAULT_QUERY } },
  gitlab: { channel: 'get-gitlab-issues', opts: { filter: defaultFilter(), page: 1 } },
};

async function issuesOf(ask: Ask, projectId: string, { path }: OverviewRepo, { service, maxAge }: { service: ForgeService; maxAge: number }): Promise<PartRead<IssueItem>> {
  const { channel, opts } = ISSUE_LISTS[service];
  try {
    const { items, openCount, totalCount } = partsOf(await ask<IssueList>(channel, projectId, path, { ...opts, maxAge }));
    const listed = listIn(items, 'the issues').map((issue) => issueItem({ ...issue, labels: issue.labels.map(({ name }) => name) }, service, path));
    return { items: listed, total: countIn(openCount ?? totalCount, listed.length) };
  } catch (error) {
    // A repository that does without issues has none.
    if (error instanceof SourceError && error.code === 'issues-off') return { items: [], total: 0 };
    throw error;
  }
}

export const issuesReader: SourceReader<IssuesSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-issue', 'edit-gitlab-issue'],
  read: ({ id }, tools) =>
    readParts<IssueItem>(tools, {
      none: NO_FORGE,
      order: (a, b) => timeIn(b.createdAt) - timeIn(a.createdAt),
      services: {
        github: { read: (repo, ask) => issuesOf(ask, id, repo, { service: 'github', maxAge: tools.maxAge }), signIn: 'Sign in to GitHub to see the issues' },
        gitlab: { read: (repo, ask) => issuesOf(ask, id, repo, { service: 'gitlab', maxAge: tools.maxAge }), signIn: 'Sign in to GitLab to see the issues' },
      },
    }),
};

const FILES: Readonly<Record<ForgeService, string>> = { github: 'get-overlapping-pulls-all', gitlab: 'get-gitlab-overlapping-pulls-all' };

/** Files are compared inside one repository: two of them may well have a file of the same name. */
async function overlapsOf(ask: Ask, projectId: string, { path }: OverviewRepo, { service, maxAge }: { service: ForgeService; maxAge: number }): Promise<PartRead<OverlapItem>> {
  const { pulls, isCut } = partsOf(await ask<OpenFiles>(FILES[service], projectId, path, { maxAge }));
  const named = ({ number, title }: ChangedFiles): OverlapItem['first'] => ({ number, title: oneLine(title) });
  const items = overlapPairs(listIn(pulls, 'the files of the pull requests')).map(({ first, second, files }): OverlapItem => ({ service, repoPath: path, first: named(first), second: named(second), files }));
  return { items, total: items.length, isCut: isCut === true };
}

/** The files of a pull request change slowly, and a read of them is the largest of all. */
const OVERLAPS_MS = 5 * 60_000;

/** `isOn` is the setting that has them compared. */
export const overlapsReader = (isOn: () => boolean): SourceReader<OverlapsSource, 'network'> => ({
  kind: 'network',
  maxAge: OVERLAPS_MS,
  events: [CHOSEN_REMOTE, 'global-settings-changed', 'edit-pull-request', 'run-pull-request-action', 'edit-gitlab-merge-request'],
  read: async ({ id }, tools) =>
    isOn()
      ? readParts<OverlapItem>(tools, {
          none: NO_FORGE,
          order: (a, b) => b.files - a.files || b.second.number - a.second.number,
          services: {
            github: { read: (repo, ask) => overlapsOf(ask, id, repo, { service: 'github', maxAge: tools.maxAge }), signIn: 'Sign in to GitHub to compare the pull requests' },
            gitlab: { read: (repo, ask) => overlapsOf(ask, id, repo, { service: 'gitlab', maxAge: tools.maxAge }), signIn: 'Sign in to GitLab to compare the merge requests' },
          },
        })
      : { off: '“Show overlapping pull requests” is off in Settings › Features.' },
});
