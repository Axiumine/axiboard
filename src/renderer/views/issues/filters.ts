// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list, as GitHub's: Author, Labels, Milestones, Assignees, Sort. Each one edits the
// search box's query (common/issue-query.ts) and the list is read for the new query.
import { DEFAULT_SORT, SORTS, sortOf, stateOf, valuesOf, withValues } from '../../../common/issue-query';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import type { PickItem } from '../pull-requests/side-picker';
import type { IssuesController } from './controller';
import type { Milestone } from './model';
import { candidates, pickItems } from './pickers';

export type FilterKey = 'author' | 'label' | 'milestone' | 'assignee' | 'sort';

/** The query's values of a filter: `no:assignee` is the assignee's "nobody". */
export function filterValues(query: string, key: FilterKey): string[] {
  if (key === 'sort') return sortOf(query) === DEFAULT_SORT ? [] : [sortOf(query)];
  const none = key === 'milestone' || key === 'assignee' ? valuesOf(query, 'no').filter((value) => value === key) : [];
  return [...valuesOf(query, key === 'label' ? 'label' : key), ...none.map(() => 'none')];
}

const check = (on: boolean): string => (on ? PICONS.check(13) : '');

/** A menu that picks one value of a qualifier (or none, or "nobody"): the current one ticked. */
function choose({ ctl, path, key, entries, anchor }: { ctl: IssuesController; path: string; key: FilterKey; entries: { value: string; label: string }[]; anchor: Element }): void {
  const query = ctl.repoData(path).query;
  const current = filterValues(query, key)[0] ?? '';
  const apply = (value: string): void => {
    let next = withValues(
      withValues(query, key, []),
      'no',
      valuesOf(query, 'no').filter((item) => item !== key),
    );
    if (value === 'none') next = withValues(next, 'no', [...valuesOf(next, 'no'), key]);
    else if (value) next = withValues(next, key, [value]);
    ctl.setQuery(path, next);
  };
  const items: MenuEntry[] = entries.map((entry) => ({ label: entry.label, icon: check(entry.value === current), onClick: () => apply(entry.value) }));
  showContextMenu(items, { anchor });
}

const isText = (value: string | undefined): value is string => value !== undefined;

async function openPeople(ctl: IssuesController, path: string, key: 'author' | 'assignee', anchor: Element): Promise<void> {
  const result = await candidates({ ctl, path }, 'users', null);
  if (!result.ok) {
    ctl.notice(path, { kind: 'error', text: result.error || 'The people could not be read.' });
    return;
  }
  const current = filterValues(ctl.repoData(path).query, key)[0];
  const logins = (result.items || []).map((item) => item.login).filter(isText);
  const entries = [
    { value: '', label: key === 'author' ? 'Any author' : 'Any assignee' },
    ...(key === 'assignee' ? [{ value: 'none', label: 'Assigned to nobody' }] : []),
    ...(current && current !== 'none' && !logins.includes(current) ? [{ value: current, label: current }] : []),
    ...logins.map((login) => ({ value: login, label: login })),
  ];
  choose({ ctl, path, key, entries, anchor });
}

async function openMilestones(ctl: IssuesController, path: string, anchor: Element): Promise<void> {
  const result = await candidates<Milestone>({ ctl, path }, 'milestones', null);
  if (!result.ok) {
    ctl.notice(path, { kind: 'error', text: result.error || 'The milestones could not be read.' });
    return;
  }
  const titles = (result.items || []).map((item) => item.title);
  const current = filterValues(ctl.repoData(path).query, 'milestone')[0];
  const entries = [{ value: '', label: 'Any milestone' }, { value: 'none', label: 'Issues with no milestone' }, ...(current && current !== 'none' && !titles.includes(current) ? [{ value: current, label: current }] : []), ...titles.map((title) => ({ value: title, label: title }))];
  choose({ ctl, path, key: 'milestone', entries, anchor });
}

/** The labels in the Pull Requests' popover, the ones the query names ticked. */
async function openLabels(ctl: IssuesController, path: string, anchor: HTMLElement): Promise<void> {
  const result = await candidates({ ctl, path }, 'labels', null);
  if (!result.ok) {
    ctl.notice(path, { kind: 'error', text: result.error || 'The labels could not be read.' });
    return;
  }
  const named = new Set<string | undefined>(filterValues(ctl.repoData(path).query, 'label'));
  const known = result.items || [];
  // A named label beyond the first hundred stays named: it has no id yet, so its name stands for it.
  const unseen: PickItem[] = [...named]
    .filter(isText)
    .filter((name) => !known.some((item) => item.name === name))
    .map((name) => ({ id: `name:${name}`, name, color: '' }));
  const current = [...known.filter((item) => named.has(item.name)), ...unseen];
  pickItems({
    where: { ctl, path },
    side: 'labels',
    anchor,
    current,
    done: (chosen) => {
      ctl.setQuery(path, withValues(ctl.repoData(path).query, 'label', chosen.map((item) => item.name).filter(isText)));
    },
  });
}

function openSort(ctl: IssuesController, path: string, anchor: Element): void {
  const query = ctl.repoData(path).query;
  const current = sortOf(query);
  showContextMenu(
    [
      { head: 'Sort by' },
      ...SORTS.map((sort) => ({
        label: sort.label,
        icon: check(sort.key === current),
        onClick: () => ctl.setQuery(path, withValues(query, 'sort', sort.key === DEFAULT_SORT ? [] : [sort.key])),
      })),
    ],
    { anchor },
  );
}

export function openFilter(ctl: IssuesController, path: string, key: FilterKey, anchor: HTMLElement): void {
  if (key === 'sort') openSort(ctl, path, anchor);
  else if (key === 'label') void openLabels(ctl, path, anchor);
  else if (key === 'milestone') void openMilestones(ctl, path, anchor);
  else void openPeople(ctl, path, key, anchor);
}

/** Whether the query is in the open or the closed state, as the two tabs over the list ask. */
export const stateTab = (query: string): 'open' | 'closed' | null => stateOf(query);
