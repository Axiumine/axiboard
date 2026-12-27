// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list is asked for: the filters of the view as the options of a call to main, which of them are on, and the
// words of the menus (the sorts, the draft choice).
import { DEFAULT_SORT } from './model';
import type { Filters, MrState } from './model';

export const STATE_TABS: readonly [state: MrState, label: string][] = [
  ['opened', 'Open'],
  ['merged', 'Merged'],
  ['closed', 'Closed'],
  ['all', 'All'],
];

export const SORTS: readonly [key: string, label: string][] = [
  ['created-desc', 'Newest'],
  ['created-asc', 'Oldest'],
  ['updated-desc', 'Recently updated'],
  ['updated-asc', 'Least recently updated'],
];

export const DRAFTS: readonly [value: Filters['draft'], label: string][] = [
  ['', 'Drafts and ready'],
  ['yes', 'Drafts only'],
  ['no', 'Ready only'],
];

/** The options of a call that reads a page of the list. */
export function listOptions(filters: Filters, page: number): Record<string, unknown> {
  const options: Record<string, unknown> = { state: filters.state, page };
  if (filters.author) options.author = filters.author;
  if (filters.assignee) options.assignee = filters.assignee;
  if (filters.reviewer) options.reviewer = filters.reviewer;
  if (filters.labels.length) options.labels = filters.labels;
  if (filters.milestone) options.milestone = filters.milestone;
  if (filters.draft) options.draft = filters.draft;
  if (filters.target) options.target = filters.target;
  if (filters.search) options.search = filters.search;
  if (filters.sort !== DEFAULT_SORT) options.sort = filters.sort;
  return options;
}

export type FilterKey = 'author' | 'assignee' | 'reviewer' | 'labels' | 'milestone' | 'draft' | 'target' | 'sort';

/** Whether a filter changes what the list shows. */
export function isOn(filters: Filters, key: FilterKey): boolean {
  if (key === 'labels') return filters.labels.length > 0;
  if (key === 'sort') return filters.sort !== DEFAULT_SORT;
  return filters[key] !== '';
}

/** Whether any filter or search is on (the state is the tabs'). */
export const anyOn = (filters: Filters): boolean => filters.search !== '' || (['author', 'assignee', 'reviewer', 'labels', 'milestone', 'draft', 'target'] as const).some((key) => isOn(filters, key));

/** The filters with none on, in the state they have. */
export const cleared = (filters: Filters): Filters => ({ ...filters, author: '', assignee: '', reviewer: '', labels: [], milestone: '', draft: '', target: '', search: '' });
