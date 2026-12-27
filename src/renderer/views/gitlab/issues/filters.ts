// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list: Author, Labels, Milestones, Assignees, Confidential, Sort. Each one edits the
// view's filter (common/gitlab-issue-filter.ts) and the list is read for the new filter.
import { ANY, DEFAULT_SORT, NONE, SORTS } from '../../../../common/gitlab-issue-filter';
import type { GitlabIssueFilter } from '../../../../common/gitlab-issue-filter';
import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import type { PickItem } from '../../pull-requests/side-picker';
import type { IssuesController } from './controller';
import type { Milestone } from './model';
import { candidates, pickItems } from './pickers';

export type FilterKey = 'author' | 'label' | 'milestone' | 'assignee' | 'confidential' | 'sort';

/** Whether the filter narrows (or orders) by what the menu of `key` picks. */
export function filterOn(filter: GitlabIssueFilter, key: FilterKey): boolean {
  const on: Record<FilterKey, boolean> = {
    author: !!filter.author,
    assignee: !!filter.assignee,
    milestone: !!filter.milestone,
    label: filter.labels.length > 0,
    confidential: filter.confidential !== 'any',
    sort: filter.sort !== DEFAULT_SORT,
  };
  return on[key];
}

interface Entry {
  value: string;
  label: string;
}

const check = (on: boolean): string => (on ? PICONS.check(13) : '');

/** A menu that picks one value: the current one ticked. */
function choose(anchor: Element, entries: Entry[], current: string, apply: (value: string) => void): void {
  const items: MenuEntry[] = entries.map((entry) => ({ label: entry.label, icon: check(entry.value === current), onClick: () => apply(entry.value) }));
  showContextMenu(items, { anchor });
}

/** The entries, with the current value among them even when the list the server gave does not hold it. */
function withCurrent(entries: Entry[], current: string): Entry[] {
  const special = [NONE, ANY].includes(current);
  return !current || special || entries.some((entry) => entry.value === current) ? entries : [...entries.slice(0, 1), { value: current, label: current }, ...entries.slice(1)];
}

const set = (ctl: IssuesController, change: Partial<GitlabIssueFilter>): void => {
  ctl.setFilter({ ...ctl.data.filter, ...change });
};

async function openPeople(ctl: IssuesController, key: 'author' | 'assignee', anchor: Element): Promise<void> {
  const result = await candidates(ctl, 'users', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The people could not be read.' });
    return;
  }
  const logins = (result.items ?? []).map((item) => String(item.login));
  const people = logins.map((login) => ({ value: login, label: login }));
  const entries = key === 'author' ? [{ value: '', label: 'Any author' }, ...people] : [{ value: '', label: 'Any assignee' }, { value: NONE, label: 'Assigned to nobody' }, { value: ANY, label: 'Assigned to anyone' }, ...people];
  const current = ctl.data.filter[key];
  choose(anchor, withCurrent(entries, current), current, (value) => set(ctl, { [key]: value }));
}

async function openMilestones(ctl: IssuesController, anchor: Element): Promise<void> {
  const result = await candidates<Milestone>(ctl, 'milestones', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The milestones could not be read.' });
    return;
  }
  const titles = (result.items ?? []).map((item) => ({ value: item.title, label: item.title }));
  const entries = [{ value: '', label: 'Any milestone' }, { value: NONE, label: 'Issues with no milestone' }, { value: ANY, label: 'Issues with a milestone' }, ...titles];
  const current = ctl.data.filter.milestone;
  choose(anchor, withCurrent(entries, current), current, (value) => set(ctl, { milestone: value }));
}

/** The labels in the Pull Requests' popover, the ones the filter names ticked. */
function openLabels(ctl: IssuesController, anchor: HTMLElement): void {
  const current: PickItem[] = ctl.data.filter.labels.map((name) => ({ id: name, name, color: '' }));
  pickItems({
    ctl,
    side: 'labels',
    anchor,
    current,
    scopes: true,
    done: (chosen) => {
      set(ctl, { labels: chosen.map((item) => String(item.name)) });
    },
  });
}

/** The filter's confidential setting a menu value stands for. */
function confidentialOf(value: string): GitlabIssueFilter['confidential'];
function confidentialOf(value: string): string {
  return value;
}

function openConfidential(ctl: IssuesController, anchor: Element): void {
  const entries = [
    { value: 'any', label: 'Any issue' },
    { value: 'only', label: 'Confidential issues' },
    { value: 'not', label: 'Issues that are not confidential' },
  ];
  choose(anchor, entries, ctl.data.filter.confidential, (value) => set(ctl, { confidential: confidentialOf(value) }));
}

function openSort(ctl: IssuesController, anchor: Element): void {
  const current = ctl.data.filter.sort;
  showContextMenu([{ head: 'Sort by' }, ...SORTS.map((sort) => ({ label: sort.label, icon: check(sort.key === current), onClick: () => set(ctl, { sort: sort.key }) }))], { anchor });
}

export function openFilter(ctl: IssuesController, key: FilterKey, anchor: HTMLElement): void {
  if (key === 'sort') openSort(ctl, anchor);
  else if (key === 'confidential') openConfidential(ctl, anchor);
  else if (key === 'label') openLabels(ctl, anchor);
  else if (key === 'milestone') void openMilestones(ctl, anchor);
  else void openPeople(ctl, key, anchor);
}
