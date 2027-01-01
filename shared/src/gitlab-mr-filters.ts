// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of merge requests may be asked for, on the desktop's window and on the terminal: the filters as the
// options of a call, which of them are on, and the choices and words of their menus. Pure: no screen, no call.

type MrState = 'opened' | 'merged' | 'closed' | 'all';

/** What the list is filtered by; an empty text (or list) is "any". */
interface Filters {
  state: MrState;
  author: string;
  assignee: string;
  reviewer: string;
  labels: string[];
  milestone: string;
  draft: '' | 'yes' | 'no';
  target: string;
  search: string;
  sort: string;
}

type FilterKey = 'author' | 'assignee' | 'reviewer' | 'labels' | 'milestone' | 'draft' | 'target' | 'sort';

type FilterChoice = { value: string; label: string };

const DEFAULT_SORT = 'created-desc';

const SORTS: readonly [key: string, label: string][] = [
  ['created-desc', 'Newest'],
  ['created-asc', 'Oldest'],
  ['updated-desc', 'Recently updated'],
  ['updated-asc', 'Least recently updated'],
];

const DRAFTS: readonly [value: Filters['draft'], label: string][] = [
  ['', 'Drafts and ready'],
  ['yes', 'Drafts only'],
  ['no', 'Ready only'],
];

/** The filters, in the order the menus stand. */
const FILTER_NAMES: readonly [key: FilterKey, label: string][] = [
  ['author', 'Author'],
  ['assignee', 'Assignee'],
  ['reviewer', 'Reviewer'],
  ['labels', 'Labels'],
  ['milestone', 'Milestone'],
  ['target', 'Target branch'],
  ['draft', 'Draft'],
  ['sort', 'Sort'],
];

const emptyFilters = (state: MrState = 'opened'): Filters => ({
  state,
  author: '',
  assignee: '',
  reviewer: '',
  labels: [],
  milestone: '',
  draft: '',
  target: '',
  search: '',
  sort: DEFAULT_SORT,
});

/** The options of a call that reads a page of the list. */
function listOptions(filters: Filters, page: number): Record<string, unknown> {
  const options: Record<string, unknown> = { state: filters.state, page };
  if (filters.author) options['author'] = filters.author;
  if (filters.assignee) options['assignee'] = filters.assignee;
  if (filters.reviewer) options['reviewer'] = filters.reviewer;
  if (filters.labels.length) options['labels'] = filters.labels;
  if (filters.milestone) options['milestone'] = filters.milestone;
  if (filters.draft) options['draft'] = filters.draft;
  if (filters.target) options['target'] = filters.target;
  if (filters.search) options['search'] = filters.search;
  if (filters.sort !== DEFAULT_SORT) options['sort'] = filters.sort;
  return options;
}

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

/** What a menu offers besides the project's own: "any", and the one the filter holds now when the first page of choices lacks it. */
const withCurrent = (current: string, names: readonly string[], first: FilterChoice[]): FilterChoice[] => [...first, ...(current && !names.includes(current) && current !== 'None' ? [{ value: current, label: current }] : []), ...names.map((name) => ({ value: name, label: name }))];

const NOBODY: Readonly<Record<'assignee' | 'reviewer', string>> = { assignee: 'Assigned to nobody', reviewer: 'Asked of nobody' };

function peopleChoices(key: 'author' | 'assignee' | 'reviewer', current: string, names: readonly string[]): FilterChoice[] {
  const nobody = key === 'author' ? [] : [{ value: 'None', label: NOBODY[key] }];
  return withCurrent(current, names, [{ value: '', label: `Any ${key}` }, ...nobody]);
}

const milestoneChoices = (current: string, titles: readonly string[]): FilterChoice[] =>
  withCurrent(current, titles, [
    { value: '', label: 'Any milestone' },
    { value: 'None', label: 'No milestone' },
  ]);

const targetChoices = (current: string, names: readonly string[]): FilterChoice[] => withCurrent(current, names, [{ value: '', label: 'Any target branch' }]);

const labelOf = (choices: readonly (readonly [string, string])[], value: string): string => choices.find(([key]) => key === value)?.[1] ?? value;

/** The filters that are on, in words: what stands over a narrowed list. */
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
  const on = FILTER_NAMES.filter(([key]) => isOn(filters, key)).map(([key, label]) => `${label}: ${words[key]}`);
  return [...search, ...on].join(' · ');
}

export { DEFAULT_SORT, SORTS, DRAFTS, FILTER_NAMES, emptyFilters, listOptions, isOn, anyOn, cleared, peopleChoices, milestoneChoices, targetChoices, filtersText };
export type { MrState, Filters, FilterKey, FilterChoice };
