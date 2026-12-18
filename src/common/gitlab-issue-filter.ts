// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter of the GitLab Issues view. GitLab's issues API has no query text like GitHub's search: it takes
// one parameter for each thing to narrow by. The filter menus edit this small model, main checks it
// (normalizeFilter) and turns it into the parameters of the request (filterParams). Pure, so main and the
// renderer share it.

export type StateFilter = 'opened' | 'closed' | 'all';
export type ConfidentialFilter = 'any' | 'only' | 'not';

/** The values GitLab takes for "no label", "no milestone", "nobody" and their opposites. */
export const NONE = 'None';
export const ANY = 'Any';

export interface GitlabIssueFilter {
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

export interface IssueSort { key: string; label: string; orderBy: string; direction: 'asc' | 'desc' }

export const DEFAULT_SORT = 'created-desc';

export const SORTS: readonly IssueSort[] = [
  { key: 'created-desc', label: 'Newest', orderBy: 'created_at', direction: 'desc' },
  { key: 'created-asc', label: 'Oldest', orderBy: 'created_at', direction: 'asc' },
  { key: 'updated-desc', label: 'Recently updated', orderBy: 'updated_at', direction: 'desc' },
  { key: 'updated-asc', label: 'Least recently updated', orderBy: 'updated_at', direction: 'asc' },
  { key: 'popularity-desc', label: 'Most popular', orderBy: 'popularity', direction: 'desc' },
  { key: 'due_date-asc', label: 'Due soonest', orderBy: 'due_date', direction: 'asc' },
  { key: 'title-asc', label: 'Title', orderBy: 'title', direction: 'asc' },
];

export const MAX_TEXT = 200;
export const MAX_LABELS = 20;
export const PAGE_SIZE = 30;

const STATES: readonly string[] = ['opened', 'closed', 'all'];
const CONFIDENTIAL: readonly string[] = ['any', 'only', 'not'];

export function defaultFilter(): GitlabIssueFilter {
  return { state: 'opened', search: '', author: '', assignee: '', labels: [], milestone: '', confidential: 'any', sort: DEFAULT_SORT };
}

/** Whether the filter narrows nothing and keeps the default order: the state is the tabs' own. */
export function isDefaultFilter(filter: GitlabIssueFilter): boolean {
  return JSON.stringify({ ...filter, state: 'opened' }) === JSON.stringify(defaultFilter());
}

export const withState = (filter: GitlabIssueFilter, state: StateFilter): GitlabIssueFilter => ({ ...filter, state });

/** A text a person typed or a menu picked: short, with no control characters. */
export const validText = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TEXT && !/\p{Cc}/u.test(value);

function oneOf<T extends string>(value: unknown, allowed: readonly string[], fallback: T): T | null {
  if (value === undefined) return fallback;
  return typeof value === 'string' && allowed.includes(value) ? value as T : null;
}

function texts(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_LABELS) return null;
  return value.every(item => validText(item) && item.trim() !== '') ? (value as string[]).map(item => item.trim()) : null;
}

function text(value: unknown): string | null {
  if (value === undefined) return '';
  return validText(value) ? value.trim() : null;
}

/** The filter a caller sent, with what it left out at its default, or null when anything in it is not valid. */
export function normalizeFilter(raw: unknown): GitlabIssueFilter | null {
  if (raw === undefined || raw === null) return defaultFilter();
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const given = raw as Record<string, unknown>;
  const parsed = {
    state: oneOf<StateFilter>(given.state, STATES, 'opened'),
    search: text(given.search),
    author: text(given.author),
    assignee: text(given.assignee),
    labels: texts(given.labels),
    milestone: text(given.milestone),
    confidential: oneOf<ConfidentialFilter>(given.confidential, CONFIDENTIAL, 'any'),
    sort: oneOf(given.sort, SORTS.map(item => item.key), DEFAULT_SORT),
  };
  return Object.values(parsed).includes(null) ? null : parsed as GitlabIssueFilter;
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
export function filterParams(filter: GitlabIssueFilter, { counts = false } = {}): Params {
  if (counts) return narrowParams(filter);
  const state = STATE_PARAM[filter.state];
  const sort = SORTS.find(item => item.key === filter.sort);
  return [...(state ? [['state', state] as [string, string]] : []), ...narrowParams(filter), ...(sort ? [['order_by', sort.orderBy], ['sort', sort.direction]] as Params : [])];
}

/** A value in a request's address: everything outside letters, digits and `-_~` is escaped, so it cannot leave the endpoint. */
export function encodeValue(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*.]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** The parameters as the query of an address. */
export const queryOf = (params: Params): string => params.map(([name, value]) => `${name}=${encodeValue(value)}`).join('&');

/** A label's scope (`type` of `type::feature`), or null for a label that has none. */
export function scopeOf(name: string): string | null {
  const at = name.indexOf('::');
  return at > 0 && at < name.length - 2 ? name.slice(0, at) : null;
}
