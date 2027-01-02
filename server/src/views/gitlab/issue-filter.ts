// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter of a project's issues on GitLab, which has one parameter for each thing to narrow by: the words searched for
// and the menus edit it, as on the desktop.
import { gitlabLine } from '@axiboard/shared/gitlab-ci-model';
import { countsText, type RepoRef } from '@axiboard/shared/issues-model';
import type { IssueRow } from '@axiboard/shared/remote/dto-gitlab';
import { CONFIDENTIAL_ENTRIES, DEFAULT_SORT, defaultFilter, isDefaultFilter, milestoneEntries, peopleEntries, scopeWildcards, SORTS, validText, withCurrent, withState, type GitlabIssueFilter } from '../../../../src/common/gitlab-issue-filter';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { pickMany } from '../forges/dialogs';
import { pickMenu, pickValue } from '../forges/filter-menu';
import type { Cursor, IssueListing, ListFilter } from '../forges/issue-service';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { gitlabProject, gitlabStart } from './issue-start';

type Key = 'author' | 'label' | 'milestone' | 'assignee' | 'confidential' | 'sort';

const TITLES: Record<Key, string> = { author: 'Author', label: 'Labels', milestone: 'Milestones', assignee: 'Assignees', confidential: 'Confidential', sort: 'Sort' };
const MENUS: readonly Key[] = ['author', 'label', 'milestone', 'assignee', 'confidential', 'sort'];

const labelOf = (entries: readonly { value: string; label: string }[], value: string): string =>
  entries
    .filter((entry) => entry.value === value)
    .map((entry) => entry.label)
    .join('');

const sortEntries = SORTS.map(({ key, label }) => ({ value: key, label }));

/** What each menu narrows by now, '' for nothing. */
function nowOf(filter: GitlabIssueFilter): Record<Key, string> {
  return {
    author: filter.author,
    label: filter.labels.join(', '),
    milestone: filter.milestone,
    assignee: filter.assignee,
    confidential: filter.confidential === 'any' ? '' : labelOf(CONFIDENTIAL_ENTRIES, filter.confidential),
    sort: filter.sort === DEFAULT_SORT ? '' : labelOf(sortEntries, filter.sort),
  };
}

function shownOf(filter: GitlabIssueFilter): string {
  if (isDefaultFilter(filter)) return '';
  const now = nowOf(filter);
  const words = filter.search ? `"${filter.search}"` : '';
  const menus = MENUS.filter((key) => now[key]).map((key) => `${TITLES[key]} ${now[key]}`);
  return 'Filter: ' + joined(words, ...menus);
}

async function listOf(link: Link, ref: RepoRef, filter: GitlabIssueFilter, after: Cursor): Promise<IssueListing> {
  const page = typeof after === 'number' ? after : 1;
  const answer = answered(await link.request('get-gitlab-issues', ref.projectId, ref.folder, withRemote(ref, { filter, page })), 'The issues could not be read.');
  const { remotes, remote, openCount, closedCount } = answer;
  const project = gitlabProject(answer);
  const line = (row: IssueRow) => ({ ...gitlabLine(row), url: row.url, milestone: row.milestone?.title ?? '', start: gitlabStart(project, row, ref.folder) });
  const named = remotes?.map((one) => ({ name: one.name, host: answer.host ?? '', slug: one.slug }));
  return { items: answer.items.map(line), next: answer.nextPage, counts: countsText(openCount, closedCount), remotes: named, remote };
}

interface Choosing {
  readonly link: Link;
  readonly ref: RepoRef;
  readonly dialogs: Dialogs;
  readonly filter: GitlabIssueFilter;
}

async function candidates({ link, ref }: Choosing, kind: 'labels' | 'users' | 'milestones', query: { query?: string } = {}) {
  return answered(await link.request('get-gitlab-issue-candidates', ref.projectId, ref.folder, withRemote(ref, { kind, ...query })), 'The list could not be read.');
}

/** The names a filter takes them by: a label's name, a user name, a milestone's title. */
function namesOf(answer: Awaited<ReturnType<typeof candidates>>): string[] {
  if (answer.kind === 'labels') return answer.items.map((item) => item.name);
  if (answer.kind === 'users') return answer.items.map((item) => item.login);
  return answer.items.map((item) => item.title);
}

const names = async (choosing: Choosing, kind: 'users' | 'milestones'): Promise<string[]> => namesOf(await candidates(choosing, kind));

/** The labels of the project; past the first page a name is asked and searched. null when left. */
async function labelNames(choosing: Choosing): Promise<string[] | null> {
  const first = await candidates(choosing, 'labels');
  const found = namesOf(first);
  const more = first.totalCount > found.length;
  const typed = more ? await choosing.dialogs.prompt({ title: 'Labels', label: 'Type a name, or nothing for the first ones', verb: 'find' }) : '';
  if (typed === null) return null;
  const wanted = typed.trim();
  return wanted ? namesOf(await candidates(choosing, 'labels', { query: wanted })) : found;
}

async function labels(choosing: Choosing): Promise<Partial<GitlabIssueFilter> | null> {
  const { dialogs, filter } = choosing;
  const known = await labelNames(choosing);
  if (known === null) return null;
  const all = [...new Set([...scopeWildcards(known), ...filter.labels, ...known])];
  const chosen = await pickMany(
    dialogs,
    'Labels',
    all.map((name) => ({ id: name, title: plainText(name) })),
    filter.labels,
  );
  return chosen && { labels: [...chosen] };
}

type Named = 'author' | 'assignee' | 'milestone';

const SET: Record<Named, (value: string) => Partial<GitlabIssueFilter>> = {
  author: (author) => ({ author }),
  assignee: (assignee) => ({ assignee }),
  milestone: (milestone) => ({ milestone }),
};

async function one(choosing: Choosing, key: Named): Promise<Partial<GitlabIssueFilter> | null> {
  const { dialogs, filter } = choosing;
  const found = await names(choosing, key === 'milestone' ? 'milestones' : 'users');
  const entries = key === 'milestone' ? milestoneEntries(found) : peopleEntries(key, found);
  const current = filter[key];
  const chosen = await pickValue(dialogs, TITLES[key], withCurrent(entries, current), current);
  return chosen === null ? null : SET[key](chosen);
}

async function confidential({ dialogs, filter }: Choosing): Promise<Partial<GitlabIssueFilter> | null> {
  const chosen = await pickValue(dialogs, TITLES.confidential, CONFIDENTIAL_ENTRIES, filter.confidential);
  const found = CONFIDENTIAL_ENTRIES.find((entry) => entry.value === chosen);
  return found ? { confidential: found.value } : null;
}

async function sort({ dialogs, filter }: Choosing): Promise<Partial<GitlabIssueFilter> | null> {
  const chosen = await pickValue(dialogs, 'Sort by', sortEntries, filter.sort);
  return chosen === null ? null : { sort: chosen };
}

const PICKS: Record<Key, (choosing: Choosing) => Promise<Partial<GitlabIssueFilter> | null>> = {
  author: (choosing) => one(choosing, 'author'),
  label: labels,
  milestone: (choosing) => one(choosing, 'milestone'),
  assignee: (choosing) => one(choosing, 'assignee'),
  confidential,
  sort,
};

async function edited(choosing: Choosing): Promise<GitlabIssueFilter | null> {
  const { dialogs, filter } = choosing;
  const now = nowOf(filter);
  const menus = MENUS.map((key) => ({ key, title: TITLES[key], now: now[key] }));
  const key = await pickMenu(dialogs, menus, !isDefaultFilter(filter));
  if (key === null) return null;
  if (key === 'clear') return { ...defaultFilter(), state: filter.state };
  const change = await PICKS[key](choosing);
  return change && { ...filter, ...change };
}

async function searched(dialogs: Dialogs, filter: GitlabIssueFilter): Promise<GitlabIssueFilter | null> {
  const typed = await dialogs.prompt({ title: 'Search issues', verb: 'find', label: 'Words of the title or the description', initial: filter.search });
  if (typed === null) return null;
  const search = typed.trim();
  if (validText(search)) return { ...filter, search };
  dialogs.notice('That search is too long, or holds characters it cannot.', 'error');
  return null;
}

export function gitlabFilter(filter: GitlabIssueFilter): ListFilter {
  const other = (next: GitlabIssueFilter | null): ListFilter | null => (next === null ? null : gitlabFilter(next));
  return {
    key: JSON.stringify(filter),
    state: filter.state,
    shown: shownOf(filter),
    withState: (state) => gitlabFilter(withState(filter, state)),
    cleared: () => gitlabFilter({ ...defaultFilter(), state: filter.state }),
    list: (link, ref, after) => listOf(link, ref, filter, after),
    search: async (dialogs) => other(await searched(dialogs, filter)),
    choose: async (link, ref, dialogs) => other(await edited({ link, ref, dialogs, filter })),
  };
}
