// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search box of the Issues view is GitHub's own: a query of words and qualifiers (`is:open
// label:"good first issue" author:ann sort:updated-desc`). The filter menus edit that text, and main
// asks GitHub's search with it, after scopedQuery has pinned it to the repository. Pure, so main and the
// renderer share it.

export const DEFAULT_QUERY = 'is:open';
export const DEFAULT_SORT = 'created-desc';
export const MAX_QUERY_LENGTH = 300;

export interface IssueSort {
  key: string;
  label: string;
}

export const SORTS: readonly IssueSort[] = [
  { key: 'created-desc', label: 'Newest' },
  { key: 'created-asc', label: 'Oldest' },
  { key: 'comments-desc', label: 'Most commented' },
  { key: 'comments-asc', label: 'Least commented' },
  { key: 'updated-desc', label: 'Recently updated' },
  { key: 'updated-asc', label: 'Least recently updated' },
];

/** The qualifiers that would take the search out of the repository or out of the issues: main drops them. */
const SCOPE_KEYS = new Set(['repo', 'org', 'user', 'owner', 'type', 'archived']);

/** The words and qualifiers of a query: a quoted part stays with its qualifier. */
export function tokens(query: string): string[] {
  const found: string[] = [];
  let current = '';
  let quoted = false;
  for (const char of query) {
    if (char === '"') quoted = !quoted;
    if (!quoted && /\s/.test(char)) {
      if (current) found.push(current);
      current = '';
    } else current += char;
  }
  if (current) found.push(current);
  return found;
}

const join = (parts: string[]): string => parts.join(' ');

/** A qualifier's key and value: `-label:"a b"` is ['label', 'a b', true]. */
function split(token: string): [key: string, value: string, negated: boolean] | null {
  const found = /^(-?)([A-Za-z]+):(.*)$/.exec(token);
  if (!found) return null;
  const [, minus = '', key = '', value = ''] = found;
  const [, inner = ''] = /^"(.*)"$/.exec(value) ?? [];
  return [key.toLowerCase(), /^".*"$/.test(value) ? inner : value, minus === '-'];
}

/** A value as a qualifier writes it: quoted when it holds a space. */
export function quote(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value;
}

const isStateToken = (token: string): boolean => /^(?:is:(?:open|closed)|state:(?:open|closed))$/i.test(token);

/** 'open' or 'closed' when the query says so, null when it takes both. */
export function stateOf(query: string): 'open' | 'closed' | null {
  const found = tokens(query).find(isStateToken);
  if (!found) return null;
  return /closed$/i.test(found) ? 'closed' : 'open';
}

/** The query with its state set (null: both). */
export function withState(query: string, state: 'open' | 'closed' | null): string {
  const rest = tokens(query).filter((token) => !isStateToken(token));
  return join(state ? [`is:${state}`, ...rest] : rest);
}

/** The values a query gives a qualifier (`label` → every label named). */
export function valuesOf(query: string, key: string): string[] {
  const values: string[] = [];
  for (const token of tokens(query)) {
    const parts = split(token);
    if (parts && parts[0] === key && !parts[2]) values.push(parts[1]);
  }
  return values;
}

/** The query with that qualifier's values set to `values` (none: the qualifier goes). */
export function withValues(query: string, key: string, values: readonly string[]): string {
  const rest = tokens(query).filter((token) => {
    const parts = split(token);
    return !(parts && parts[0] === key && !parts[2]);
  });
  return join([...rest, ...values.map((value) => `${key}:${quote(value)}`)]);
}

/** The query's sort, or the default. */
export function sortOf(query: string): string {
  const found = valuesOf(query, 'sort')[0];
  return SORTS.find((sort) => sort.key === found)?.key ?? DEFAULT_SORT;
}

/** The filter menus over the list, in the order they stand. */
export type FilterKey = 'author' | 'label' | 'milestone' | 'assignee' | 'sort';

/** One choice of a filter menu: the value it gives the query ('' takes it away) and its words. */
export interface FilterEntry {
  value: string;
  label: string;
}

/** The query's values of a filter: `no:assignee` is the assignee's "nobody". */
export function filterValues(query: string, key: FilterKey): string[] {
  if (key === 'sort') return sortOf(query) === DEFAULT_SORT ? [] : [sortOf(query)];
  const none = key === 'milestone' || key === 'assignee' ? valuesOf(query, 'no').filter((value) => value === key) : [];
  return [...valuesOf(query, key), ...none.map(() => 'none')];
}

/** The query with a filter's one value set: 'none' is "nobody" or "no milestone", '' takes the filter away. */
export function withFilter(query: string, key: 'author' | 'assignee' | 'milestone', value: string): string {
  const others = valuesOf(query, 'no').filter((item) => item !== key);
  const next = withValues(withValues(query, key, []), 'no', others);
  if (value === 'none') return withValues(next, 'no', [...others, key]);
  return value ? withValues(next, key, [value]) : next;
}

/** The value the query names, when the list that was read does not hold it: it stays a choice. */
const unlisted = (values: readonly string[], current: string | undefined): FilterEntry[] => (current && current !== 'none' && !values.includes(current) ? [{ value: current, label: current }] : []);

/** The choices of the Author and Assignees menus. */
export function peopleEntries(key: 'author' | 'assignee', logins: readonly string[], current: string | undefined): FilterEntry[] {
  const first = [{ value: '', label: key === 'author' ? 'Any author' : 'Any assignee' }, ...(key === 'assignee' ? [{ value: 'none', label: 'Assigned to nobody' }] : [])];
  return [...first, ...unlisted(logins, current), ...logins.map((login) => ({ value: login, label: login }))];
}

/** The choices of the Milestones menu. */
export function milestoneEntries(titles: readonly string[], current: string | undefined): FilterEntry[] {
  return [{ value: '', label: 'Any milestone' }, { value: 'none', label: 'Issues with no milestone' }, ...unlisted(titles, current), ...titles.map((title) => ({ value: title, label: title }))];
}

/** Whether the query holds anything beyond the default (open issues, newest first). */
export function isDefaultQuery(query: string): boolean {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a word of a search filter, not a secret
  return tokens(query).every((token) => token === DEFAULT_QUERY);
}

/** A query GitHub's search can be asked: no control characters, not longer than the box allows. */
export function validQuery(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_QUERY_LENGTH && !/\p{Cc}/u.test(value);
}

/** The query kept to the repository's issues: what would leave them is dropped, the repository is named. */
export function scopedQuery(query: string, repo: string): string {
  const kept = tokens(query).filter((token) => {
    const parts = split(token);
    if (!parts) return true;
    if (SCOPE_KEYS.has(parts[0])) return false;
    return !(parts[0] === 'is' && /^(?:pr|pull-request|merged|draft)$/i.test(parts[1]));
  });
  return join([`repo:${repo}`, 'is:issue', ...kept]);
}
