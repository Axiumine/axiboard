// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of GitLab's merge requests is asked for: its filters as the options of a call to main, which of them are
// on, and the choices and words of their menus. Pure: the desktop's view, the phone app and the terminal share it.

type MrStateFilter = 'opened' | 'merged' | 'closed' | 'all';

interface Filters {
  state: MrStateFilter;
  author: string;
  /** A user name, 'None' (nobody), or ''; the reviewer too. */
  assignee: string;
  reviewer: string;
  labels: string[];
  milestone: string;
  draft: '' | 'yes' | 'no';
  target: string;
  search: string;
  sort: string;
}

const DEFAULT_SORT = 'created-desc';

const emptyFilters = (state: MrStateFilter = 'opened'): Filters => ({ state, author: '', assignee: '', reviewer: '', labels: [], milestone: '', draft: '', target: '', search: '', sort: DEFAULT_SORT });

const SORTS: readonly (readonly [key: string, label: string])[] = [
  ['created-desc', 'Newest'],
  ['created-asc', 'Oldest'],
  ['updated-desc', 'Recently updated'],
  ['updated-asc', 'Least recently updated'],
];

const DRAFTS: readonly (readonly [value: Filters['draft'], label: string])[] = [
  ['', 'Drafts and ready'],
  ['yes', 'Drafts only'],
  ['no', 'Ready only'],
];

/** The options of a call that reads a page of the list. */
function listOptions(filters: Filters, page: number): Record<string, unknown> {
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

type FilterKey = 'author' | 'assignee' | 'reviewer' | 'labels' | 'milestone' | 'draft' | 'target' | 'sort';

/** The filter menus over the list, in their order. */
const FILTERS: readonly (readonly [key: FilterKey, label: string])[] = [
  ['author', 'Author'],
  ['assignee', 'Assignee'],
  ['reviewer', 'Reviewer'],
  ['labels', 'Labels'],
  ['milestone', 'Milestone'],
  ['target', 'Target branch'],
  ['draft', 'Draft'],
  ['sort', 'Sort'],
];

/** The choices of a menu before the project's own: '' narrows nothing. */
const FILTER_CHOICES: Readonly<Record<'author' | 'assignee' | 'reviewer' | 'milestone' | 'target', readonly { value: string; label: string }[]>> = {
  author: [{ value: '', label: 'Any author' }],
  assignee: [
    { value: '', label: 'Any assignee' },
    { value: 'None', label: 'Assigned to nobody' },
  ],
  reviewer: [
    { value: '', label: 'Any reviewer' },
    { value: 'None', label: 'Asked of nobody' },
  ],
  milestone: [
    { value: '', label: 'Any milestone' },
    { value: 'None', label: 'No milestone' },
  ],
  target: [{ value: '', label: 'Any target branch' }],
};

type FilterChoice = { value: string; label: string };

/** What a menu offers: the choices before the project's own, the one the filter holds now when the first page of the project's lacks it, then those. */
const offered = (key: keyof typeof FILTER_CHOICES, current: string, names: readonly string[]): FilterChoice[] => [...FILTER_CHOICES[key], ...(current && !names.includes(current) && current !== 'None' ? [{ value: current, label: current }] : []), ...names.map((name) => ({ value: name, label: name }))];

const peopleChoices = (key: 'author' | 'assignee' | 'reviewer', current: string, names: readonly string[]): FilterChoice[] => offered(key, current, names);
const milestoneChoices = (current: string, titles: readonly string[]): FilterChoice[] => offered('milestone', current, titles);
const targetChoices = (current: string, names: readonly string[]): FilterChoice[] => offered('target', current, names);

/** Whether a filter changes what the list shows. */
function isOn(filters: Filters, key: FilterKey): boolean {
  if (key === 'labels') return filters.labels.length > 0;
  if (key === 'sort') return filters.sort !== DEFAULT_SORT;
  return filters[key] !== '';
}

/** Whether any filter or search is on (the state is the tabs'). */
const anyOn = (filters: Filters): boolean => filters.search !== '' || (['author', 'assignee', 'reviewer', 'labels', 'milestone', 'draft', 'target'] as const).some((key) => isOn(filters, key));

/** The filters with none on, in the state they have. */
const cleared = (filters: Filters): Filters => ({ ...filters, author: '', assignee: '', reviewer: '', labels: [], milestone: '', draft: '', target: '', search: '' });

const labelOf = (choices: readonly (readonly [string, string])[], value: string): string => choices.find(([key]) => key === value)?.[1] ?? value;

/** The filters that are on, in words: what stands over a narrowed list on the terminal. */
function filtersText(filters: Filters): string {
  const words: Record<FilterKey, string> = {
    author: filters.author,
    assignee: filters.assignee,
    reviewer: filters.reviewer,
    labels: filters.labels.join(', '),
    milestone: filters.milestone,
    target: filters.target,
    draft: labelOf(DRAFTS, filters.draft),
    sort: labelOf(SORTS, filters.sort),
  };
  const search = filters.search ? [`Search: “${filters.search}”`] : [];
  const on = FILTERS.filter(([key]) => isOn(filters, key)).map(([key, label]) => `${label}: ${words[key]}`);
  return [...search, ...on].join(' · ');
}

export { DEFAULT_SORT, emptyFilters, SORTS, DRAFTS, listOptions, FILTERS, FILTER_CHOICES, isOn, anyOn, cleared, peopleChoices, milestoneChoices, targetChoices, filtersText };
export type { Filters, FilterKey, FilterChoice, MrStateFilter };
