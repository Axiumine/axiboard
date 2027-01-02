// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's search over a repository's issues: the box holds GitHub's own query, and the menus edit it, as on the desktop.
import { countsText, githubLine, type IssueState, type RepoRef } from '@axiboard/shared/issues-model';
import type { GithubIssueRow } from '@axiboard/shared/remote/dto-issues';
import { DEFAULT_QUERY, DEFAULT_SORT, filterValues, isDefaultQuery, milestoneEntries, peopleEntries, SORTS, sortOf, stateOf, validQuery, withFilter, withState, withValues, type FilterKey } from '@axiboard/shared/issue-query';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { pickMany } from '../forges/dialogs';
import { pickMenu, pickValue } from '../forges/filter-menu';
import type { Cursor, IssueListing, ListFilter } from '../forges/issue-service';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';
import { githubStart } from './issue-start';

const SEARCH_HELP = "GitHub's own search: words, is:open, is:closed, author:, label:, assignee:, milestone:, no:label, sort:";

const QUERY_STATE: Record<IssueState, 'open' | 'closed' | null> = { opened: 'open', closed: 'closed', all: null };
const TAB: Record<'open' | 'closed', IssueState> = { open: 'opened', closed: 'closed' };

const TITLES: Record<FilterKey, string> = { author: 'Author', label: 'Labels', milestone: 'Milestones', assignee: 'Assignees', sort: 'Sort' };
const MENUS: readonly FilterKey[] = ['author', 'label', 'milestone', 'assignee', 'sort'];

async function listOf(link: Link, ref: RepoRef, query: string, after: Cursor): Promise<IssueListing> {
  const answer = answered(await link.request('get-issues', ref.projectId, ref.folder, withRemote(ref, { query, after: typeof after === 'string' ? after : null })), 'The issues could not be read.');
  const { remotes, remote, openCount, closedCount } = answer;
  const line = (row: GithubIssueRow) => ({ ...githubLine(row), url: row.url, milestone: row.milestone?.title ?? '', start: githubStart(row, ref.folder) });
  return { items: (answer.items ?? []).map(line), next: answer.hasNextPage ? (answer.endCursor ?? null) : null, counts: countsText(openCount, closedCount), remotes, remote };
}

interface Choosing {
  readonly link: Link;
  readonly ref: RepoRef;
  readonly dialogs: Dialogs;
  readonly query: string;
}

type Kind = 'labels' | 'users' | 'milestones';

async function candidates({ link, ref }: Choosing, kind: Kind, query: { query?: string } = {}) {
  return answered(await link.request('get-issue-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...query })), 'The list could not be read.');
}

/** The words a query takes them by. */
const namesOf = (answer: Awaited<ReturnType<typeof candidates>>): string[] => (answer.items ?? []).flatMap((item) => [item.login ?? item.name ?? item.title].filter((name) => name !== undefined));

/** The people or the open milestones of the repository. */
const names = async (choosing: Choosing, kind: Kind): Promise<string[]> => namesOf(await candidates(choosing, kind));

/** The labels of the repository; past the first page a name is asked and searched. null when left. */
async function labelNames(choosing: Choosing): Promise<string[] | null> {
  const first = await candidates(choosing, 'labels');
  const found = namesOf(first);
  const more = (first.totalCount ?? 0) > found.length;
  const typed = more ? await choosing.dialogs.prompt({ title: 'Labels', label: 'Type a name, or nothing for the first ones', verb: 'find' }) : '';
  if (typed === null) return null;
  const wanted = typed.trim();
  return wanted ? namesOf(await candidates(choosing, 'labels', { query: wanted })) : found;
}

async function labels(choosing: Choosing): Promise<string | null> {
  const { dialogs, query } = choosing;
  const named = filterValues(query, 'label');
  const known = await labelNames(choosing);
  if (known === null) return null;
  // A label the query names beyond the first ones read stays a choice.
  const all = [...new Set([...named, ...known])];
  const chosen = await pickMany(
    dialogs,
    'Labels',
    all.map((name) => ({ id: name, title: plainText(name) })),
    named,
  );
  return chosen && withValues(query, 'label', [...chosen]);
}

async function sort({ dialogs, query }: Choosing): Promise<string | null> {
  const entries = SORTS.map(({ key, label }) => ({ value: key, label }));
  const chosen = await pickValue(dialogs, 'Sort by', entries, sortOf(query));
  if (chosen === null) return null;
  return withValues(query, 'sort', chosen === DEFAULT_SORT ? [] : [chosen]);
}

async function one(choosing: Choosing, key: 'author' | 'assignee' | 'milestone'): Promise<string | null> {
  const { dialogs, query } = choosing;
  const current = filterValues(query, key)[0];
  const found = await names(choosing, key === 'milestone' ? 'milestones' : 'users');
  const entries = key === 'milestone' ? milestoneEntries(found, current) : peopleEntries(key, found, current);
  const chosen = await pickValue(dialogs, TITLES[key], entries, current ?? '');
  return chosen === null ? null : withFilter(query, key, chosen);
}

async function edited(choosing: Choosing): Promise<string | null> {
  const menus = MENUS.map((key) => ({ key, title: TITLES[key], now: filterValues(choosing.query, key).join(', ') }));
  const key = await pickMenu(choosing.dialogs, menus, !isDefaultQuery(choosing.query));
  if (key === null) return null;
  if (key === 'clear') return DEFAULT_QUERY;
  if (key === 'label') return labels(choosing);
  return key === 'sort' ? await sort(choosing) : await one(choosing, key);
}

async function searched(dialogs: Dialogs, query: string): Promise<string | null> {
  const typed = await dialogs.prompt({ title: 'Search issues', label: SEARCH_HELP, verb: 'find', initial: query });
  if (typed === null) return null;
  const next = typed.trim();
  if (validQuery(next)) return next;
  dialogs.notice('That search is too long, or holds characters it cannot.', 'error');
  return null;
}

export function githubFilter(query: string): ListFilter {
  const state = stateOf(query);
  const other = (next: string | null): ListFilter | null => (next === null ? null : githubFilter(next));
  return {
    key: query,
    state: state === null ? 'all' : TAB[state],
    shown: isDefaultQuery(query) ? '' : `Search: ${query}`,
    withState: (next) => githubFilter(withState(query, QUERY_STATE[next])),
    cleared: () => githubFilter(DEFAULT_QUERY),
    list: (link, ref, after) => listOf(link, ref, query, after),
    search: async (dialogs) => other(await searched(dialogs, query)),
    choose: async (link, ref, dialogs) => other(await edited({ link, ref, dialogs, query })),
  };
}
