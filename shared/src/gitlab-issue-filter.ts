// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter of the GitLab Issues view. GitLab's issues API has no query text like GitHub's search: it takes
// one parameter for each thing to narrow by. The filter menus edit this small model, main checks it
// (normalizeFilter) and turns it into the parameters of the request (filterParams). Pure: main, the renderer
// and the phone app share it.

type StateFilter = 'opened' | 'closed' | 'all';
type ConfidentialFilter = 'any' | 'only' | 'not';

/** The values GitLab takes for "no label", "no milestone", "nobody" and their opposites. */
const NONE = 'None';
const ANY = 'Any';

interface GitlabIssueFilter {
  state: StateFilter;
  search: string;
  /** A user name, or ''. */
  author: string;
  /** A user name, NONE (nobody), ANY (somebody), or ''. */
  assignee: string;
  /** Label names, scoped ones (`key::value`, `key::*`) too; an issue must carry all of them. */
  labels: string[];
  /** A milestone title, NONE, ANY, or ''. */
  milestone: string;
  confidential: ConfidentialFilter;
  sort: string;
}

interface IssueSort {
  key: string;
  label: string;
  orderBy: string;
  direction: 'asc' | 'desc';
}

const DEFAULT_SORT = 'created-desc';

const SORTS: readonly IssueSort[] = [
  { key: 'created-desc', label: 'Newest', orderBy: 'created_at', direction: 'desc' },
  { key: 'created-asc', label: 'Oldest', orderBy: 'created_at', direction: 'asc' },
  { key: 'updated-desc', label: 'Recently updated', orderBy: 'updated_at', direction: 'desc' },
  { key: 'updated-asc', label: 'Least recently updated', orderBy: 'updated_at', direction: 'asc' },
  { key: 'popularity-desc', label: 'Most popular', orderBy: 'popularity', direction: 'desc' },
  { key: 'due_date-asc', label: 'Due soonest', orderBy: 'due_date', direction: 'asc' },
  { key: 'title-asc', label: 'Title', orderBy: 'title', direction: 'asc' },
];

const MAX_TEXT = 200;
const MAX_LABELS = 20;
const PAGE_SIZE = 30;

const STATES: readonly StateFilter[] = ['opened', 'closed', 'all'];
const CONFIDENTIAL: readonly ConfidentialFilter[] = ['any', 'only', 'not'];

function defaultFilter(): GitlabIssueFilter {
  return { state: 'opened', search: '', author: '', assignee: '', labels: [], milestone: '', confidential: 'any', sort: DEFAULT_SORT };
}

/** Whether the filter narrows nothing and keeps the default order: the state is the tabs' own. */
function isDefaultFilter(filter: GitlabIssueFilter): boolean {
  return JSON.stringify({ ...filter, state: 'opened' }) === JSON.stringify(defaultFilter());
}

/** What a filter menu edits. */
type FilterKey = 'author' | 'label' | 'milestone' | 'assignee' | 'confidential' | 'sort';

/** The filter menus over the list, in their order. */
const FILTERS: readonly (readonly [key: FilterKey, label: string])[] = [
  ['author', 'Author'],
  ['label', 'Labels'],
  ['milestone', 'Milestones'],
  ['assignee', 'Assignees'],
  ['confidential', 'Confidential'],
  ['sort', 'Sort'],
];

/** The choices of a menu before the project's own: '' narrows nothing. */
const FILTER_CHOICES: Readonly<Record<'author' | 'assignee' | 'milestone', readonly { value: string; label: string }[]>> = {
  author: [{ value: '', label: 'Any author' }],
  assignee: [
    { value: '', label: 'Any assignee' },
    { value: NONE, label: 'Assigned to nobody' },
    { value: ANY, label: 'Assigned to anyone' },
  ],
  milestone: [
    { value: '', label: 'Any milestone' },
    { value: NONE, label: 'Issues with no milestone' },
    { value: ANY, label: 'Issues with a milestone' },
  ],
};

const CONFIDENTIAL_CHOICES: readonly { value: ConfidentialFilter; label: string }[] = [
  { value: 'any', label: 'Any issue' },
  { value: 'only', label: 'Confidential issues' },
  { value: 'not', label: 'Issues that are not confidential' },
];

/** Whether the filter narrows (or orders) by what the menu of `key` picks. */
function filterOn(filter: GitlabIssueFilter, key: FilterKey): boolean {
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

const withState = (filter: GitlabIssueFilter, state: StateFilter): GitlabIssueFilter => ({ ...filter, state });

/** A text a person typed or a menu picked: short, with no control characters. */
const validText = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TEXT && !/\p{Cc}/u.test(value);

const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isLabel = (value: unknown): value is string => validText(value) && value.trim() !== '';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && !Array.isArray(value);

/** Whether nothing the caller sent was refused: each part of the filter has a value. */
const isComplete = (parsed: { [K in keyof GitlabIssueFilter]: GitlabIssueFilter[K] | null }): parsed is GitlabIssueFilter => !Object.values(parsed).includes(null);

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T | null {
  if (value === undefined) return fallback;
  return allowed.find((item) => item === value) ?? null;
}

function texts(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!isList(value) || value.length > MAX_LABELS) return null;
  return value.every(isLabel) ? value.map((item) => item.trim()) : null;
}

function text(value: unknown): string | null {
  if (value === undefined) return '';
  return validText(value) ? value.trim() : null;
}

/** The filter a caller sent, with what it left out at its default, or null when anything in it is not valid. */
function normalizeFilter(raw: unknown): GitlabIssueFilter | null {
  if (raw === undefined || raw === null) return defaultFilter();
  if (!isRecord(raw)) return null;
  const parsed = {
    state: oneOf<StateFilter>(raw.state, STATES, 'opened'),
    search: text(raw.search),
    author: text(raw.author),
    assignee: text(raw.assignee),
    labels: texts(raw.labels),
    milestone: text(raw.milestone),
    confidential: oneOf<ConfidentialFilter>(raw.confidential, CONFIDENTIAL, 'any'),
    sort: oneOf(
      raw.sort,
      SORTS.map((item) => item.key),
      DEFAULT_SORT,
    ),
  };
  return isComplete(parsed) ? parsed : null;
}

type Params = [name: string, value: string][];

const STATE_PARAM: Record<StateFilter, string | null> = { opened: 'opened', closed: 'closed', all: null };
const CONFIDENTIAL_PARAM: Record<ConfidentialFilter, string | null> = { any: null, only: 'true', not: 'false' };

function assigneeParams(assignee: string): Params {
  if (!assignee) return [];
  if (assignee === NONE || assignee === ANY) return [['assignee_id', assignee]];
  return [['assignee_username', assignee]];
}

function narrowParams(filter: GitlabIssueFilter): Params {
  const params: Params = [];
  if (filter.search) params.push(['search', filter.search], ['in', 'title,description']);
  if (filter.author) params.push(['author_username', filter.author]);
  params.push(...assigneeParams(filter.assignee));
  if (filter.labels.length) params.push(['labels', filter.labels.join(',')]);
  if (filter.milestone) params.push(['milestone', filter.milestone]);
  const confidential = CONFIDENTIAL_PARAM[filter.confidential];
  if (confidential) params.push(['confidential', confidential]);
  return params;
}

/** The parameters of the request for a filter: the state and the order are left out when only counts are wanted (`counts`). */
function filterParams(filter: GitlabIssueFilter, { counts = false } = {}): Params {
  if (counts) return narrowParams(filter);
  const state = STATE_PARAM[filter.state];
  const sort = SORTS.find((item) => item.key === filter.sort);
  return [
    ...(state ? [['state', state] as [string, string]] : []),
    ...narrowParams(filter),
    ...(sort
      ? ([
          ['order_by', sort.orderBy],
          ['sort', sort.direction],
        ] as Params)
      : []),
  ];
}

/** A value in a request's address: everything outside letters, digits and `-_~` is escaped, so it cannot leave the endpoint. */
function encodeValue(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*.]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** The parameters as the query of an address. */
const queryOf = (params: Params): string => params.map(([name, value]) => `${name}=${encodeValue(value)}`).join('&');

/** A label's scope (`type` of `type::feature`), or null for a label that has none. */
function scopeOf(name: string): string | null {
  const at = name.indexOf('::');
  return at > 0 && at < name.length - 2 ? name.slice(0, at) : null;
}

/** One choice of a filter menu. */
interface FilterEntry {
  value: string;
  label: string;
}

/** The choices of the Author and Assignees menus, whole, as Axiboard Server lists them. */
function peopleEntries(key: 'author' | 'assignee', logins: readonly string[]): FilterEntry[] {
  return [...FILTER_CHOICES[key], ...logins.map((login) => ({ value: login, label: login }))];
}

/** The choices of the Milestones menu, whole. */
function milestoneEntries(titles: readonly string[]): FilterEntry[] {
  return [...FILTER_CHOICES.milestone, ...titles.map((title) => ({ value: title, label: title }))];
}

/** The choices, with the current value among them even when the list the server gave does not hold it. */
function withCurrent(entries: FilterEntry[], current: string): FilterEntry[] {
  const special = [NONE, ANY].includes(current);
  return !current || special || entries.some((entry) => entry.value === current) ? entries : [...entries.slice(0, 1), { value: current, label: current }, ...entries.slice(1)];
}

/** `scope::*` for each scope of these labels, once: as a filter it takes any value of it. */
function anyOfScopes(names: readonly string[]): string[] {
  const scopes = new Set(names.map(scopeOf).filter((scope) => scope !== null));
  return [...scopes].map((scope) => `${scope}::*`);
}

export { NONE, ANY, DEFAULT_SORT, SORTS, PAGE_SIZE, FILTERS, FILTER_CHOICES, CONFIDENTIAL_CHOICES, filterOn, defaultFilter, isDefaultFilter, withState, validText, normalizeFilter, filterParams, encodeValue, queryOf, scopeOf, anyOfScopes, peopleEntries, milestoneEntries, withCurrent };
export type { StateFilter, ConfidentialFilter, GitlabIssueFilter, IssueSort, FilterKey, FilterEntry };
