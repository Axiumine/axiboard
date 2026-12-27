// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests list shows: one repository's pull requests narrowed by
// the states filter, People and the search, and several repositories' merged
// into one list. tab.tsx gives them out.
import { present } from '../../../common/present';
import { mergeRepoLists } from '../../../../shared/src/repo-selection';
import { gitRepoColors } from '../worktrees/repo-tabs';
import { titleEditOf, type TitleEdit } from './list';
import { PR_DEFAULT_FILTER, prMergeLists, prPageStates } from './list-helpers';
import { prByPeople, prPromptText, prSearchMatch, type PrTexts, type PromptRepo, type Search, type SearchWhere } from './search';
import { prFilterOf, prPageItems, prPeopleOf, prRepoIndex, prRepoLabel, prRepoState, prSearchOf, prShownRepos, type Pr, type PrEntry, type PrMerged, type PrMergedRow, type PrRepoData, type PrTabState, type PrTextsState, type PrView, type Project } from './tab-model';

/** Of the candidates, those the search finds and where, and how many of their texts have come and are to come. */
function searchShown(candidates: Pr[], texts: Pick<PrTextsState, 'map' | 'failed'>, search: Search): Pick<PrView, 'items' | 'where' | 'read' | 'unread'> {
  const where = new Map<number, SearchWhere>();
  const items: Pr[] = [];
  let read = 0;
  let unread = 0;
  for (const pr of candidates) {
    const known = texts.map.get(pr.number) || null;
    if (known) read++;
    else if (!texts.failed.has(pr.number)) unread++;
    const result = prSearchMatch(pr, known, search);
    if (result.match) {
      items.push(pr);
      where.set(pr.number, result.where);
    }
  }
  return { items, where, read, unread };
}

/**
 * What the list shows for the states filter, People and the search: { items,
 * candidates (what the search looks through), search, where (number → where
 * the words were found), read (how many candidates' texts have come), unread
 * (how many are still to come), people, narrowed }.
 */
export function prShownView(data: Pick<PrRepoData, 'open' | 'page'> & { texts?: Pick<PrTextsState, 'map' | 'failed'> }, state: Partial<Pick<PrTabState, 'filter' | 'people' | 'search'>> | null | undefined): PrView {
  const byState = prMergeLists(data.open?.items, prPageItems(data), state?.filter || PR_DEFAULT_FILTER) as Pr[];
  const people = state?.people || [];
  const candidates = people.length ? byState.filter((pr) => prByPeople(pr, people)) : byState;
  const search = prSearchOf(state);
  const narrowed = people.length > 0 || search.terms.length > 0;
  if (!search.terms.length) return { items: candidates, candidates, search, where: null, read: 0, unread: 0, people, narrowed };
  const texts = data.texts || { map: new Map<number, PrTexts>(), failed: new Set<number>() };
  return { ...searchShown(candidates, texts, search), candidates, search, people, narrowed };
}

/** The repositories shown with their data and the name and color their rows carry. */
export function prMultiEntries(project: Project, state: PrTabState): PrEntry[] {
  const colors = gitRepoColors(project, state.repositories);
  return prShownRepos(state).map((repo) => ({
    repo,
    path: repo.path,
    index: prRepoIndex(state, repo.path),
    data: prRepoState(project.id, state, repo.path),
    tag: { name: prRepoLabel(repo), color: colors[repo.colorKey || repo.path] || '', title: repo.path },
  }));
}

/** Where the search found its words in a pull request of a view. */
function whereIn(view: PrView | null | undefined, pr: Pr): SearchWhere | null {
  /* v8 ignore next -- the `|| null` cannot run: a row the view lists always has its where */
  return view && view.where ? view.where.get(pr.number) || null : null;
}

/** Whether a repository has closed or merged pull requests still to read: a page not read yet counts, one that failed does not (it has its Retry). */
function hasMorePages(data: PrRepoData): boolean {
  if (!data.open) return !data.error;
  if (data.page.loaded) return data.page.hasNextPage;
  return !data.page.error;
}

/** Each repository's view: its open rows, and its closed and merged ones to merge by date. */
function readViews(entries: PrEntry[], state: PrTabState): { views: Map<string, PrView | null>; open: PrMergedRow[]; lists: PrMerged['lists'] } {
  const paged = prPageStates(prFilterOf(state)).length > 0;
  const views = new Map<string, PrView | null>();
  const open: PrMergedRow[] = [];
  const lists: PrMerged['lists'] = [];
  entries.forEach((entry, order) => {
    const { data } = entry;
    const view = data.open ? prShownView(data, state) : null;
    views.set(entry.path, view);
    const items = view ? view.items : [];
    for (const pr of items) if (pr.state === 'OPEN') open.push({ entry, order, pr, where: whereIn(view, pr) });
    lists.push({ key: entry.path, items: items.filter((pr) => pr.state !== 'OPEN'), hasMore: paged && hasMorePages(data) });
  });
  return { views, open, lists };
}

/**
 * The list of several repositories, from entries [{ path, data, ... }]. Each
 * repository is narrowed by the states filter, People and the search as it is
 * alone (prShownView). Every open pull request shows: those lists are read
 * whole. Closed and merged ones come a page at a time per repository, newest
 * first, so they are merged by date only as far as every repository has read
 * (mergeRepoLists): past that, a page not read yet could hold newer ones.
 * Newest first, then the tabs' order, then the number.
 */
export function prMergeRepoViews(entries: PrEntry[], state: PrTabState): PrMerged {
  const { views, open, lists } = readViews(entries, state);
  const merge = mergeRepoLists(lists, (pr: Pr) => Date.parse(String(pr.createdAt)));
  const rows = [...open];
  for (const { key, item } of merge.merged) {
    const order = entries.findIndex((entry) => entry.path === key);
    rows.push({ entry: present(entries[order], 'repository'), order, pr: item, where: whereIn(views.get(key), item) });
  }
  rows.sort((a, b) => (b.pr.createdAt || '').localeCompare(a.pr.createdAt || '') || a.order - b.order || b.pr.number - a.pr.number);
  const read = [...views.values()].reduce((n, view) => n + (view ? view.read : 0), 0);
  const unread = [...views.values()].reduce((n, view) => n + (view ? view.unread : 0), 0);
  const search = prSearchOf(state);
  const people = prPeopleOf(state);
  return {
    rows,
    items: rows.map((row) => row.pr),
    views,
    lists,
    held: merge.held,
    hasMore: merge.hasMore,
    search,
    people,
    narrowed: people.length > 0 || search.terms.length > 0,
    read,
    unread,
  };
}

/** The prompt of several repositories: the one of each, with its own repository named, one after the other. */
export function prMultiPromptText(kind: string, rows: Pick<PrMergedRow, 'entry' | 'pr'>[]): string {
  const groups = new Map<string, { repo: PromptRepo | undefined; prs: Pr[] }>();
  for (const row of rows) {
    const group = groups.get(row.entry.path) ?? { repo: row.entry.data.open?.repo, prs: new Array<Pr>() };
    groups.set(row.entry.path, group);
    group.prs.push(row.pr);
  }
  return [...groups.values()]
    .map((group) => prPromptText(kind, group.prs, group.repo))
    .filter(Boolean)
    .join('\n');
}

/** The title edit of this row, if it is the one being edited: its text is the draft. */
export function prTitleEditOf(data: Pick<PrRepoData, 'titleEdit' | 'drafts'>, pr: Pick<Pr, 'number' | 'title'>): TitleEdit | null {
  return titleEditOf(data, pr);
}
