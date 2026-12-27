// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-filters.ts — what the list of merge requests may be asked for: the state, the filters, the search, the
// sort and the page, each checked, and the query string they make. Values reach GitLab only percent-encoded inside
// a query string, never as arguments of glab.

import { isBranchName, listOf, oneOf } from '../pull-request-edits';
import { fieldsIn, isList, isWhole } from '../../common/unknown-values';

const STATES = ['opened', 'merged', 'closed', 'all'] as const;
export type MrState = (typeof STATES)[number];

export type SortKey = 'created-desc' | 'created-asc' | 'updated-desc' | 'updated-asc';

/** The sorts the view offers, by key: GitLab's order_by and sort. */
const SORTS: Record<SortKey, [orderBy: string, sort: string]> = {
  'created-desc': ['created_at', 'desc'],
  'created-asc': ['created_at', 'asc'],
  'updated-desc': ['updated_at', 'desc'],
  'updated-asc': ['updated_at', 'asc'],
};

/** What a request for a list may carry, once checked: only the fields that were given. */
export interface Filters {
  state?: MrState;
  page?: number;
  author?: string;
  assignee?: string;
  reviewer?: string;
  labels?: string[];
  milestone?: string;
  draft?: 'yes' | 'no';
  target?: string;
  search?: string;
  sort?: SortKey;
}

const MAX_LABELS = 20;
const USERNAME = /^[A-Za-z0-9_.-]{1,255}$/;
const SPECIAL = new Set(['None', 'Any']);

/** A text of at most `max` characters with no control character. */
export function isPlain(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && !hasControl(value);
}

/** Whether a text holds a control character (a line break, a tab, the escape). */
function hasControl(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

const isUser = (value: unknown): boolean => typeof value === 'string' && USERNAME.test(value);
const isUserOrSpecial = (value: unknown): boolean => isUser(value) || (typeof value === 'string' && SPECIAL.has(value));
const isLabelName = (value: unknown): boolean => isPlain(value, 255) && !value.includes(',');
const isPage = (value: unknown): boolean => isWhole(value) && Number.isSafeInteger(value) && value >= 1 && value <= 10_000;

const CHECKS: Record<keyof Filters, (value: unknown) => boolean> = {
  state: oneOf(...STATES),
  page: isPage,
  author: isUser,
  assignee: isUserOrSpecial,
  reviewer: isUserOrSpecial,
  labels: (value) => isList(value) && listOf(isLabelName)(value) && value.length <= MAX_LABELS,
  milestone: (value) => isPlain(value, 255),
  draft: oneOf('yes', 'no'),
  target: isBranchName,
  search: (value) => isPlain(value, 200),
  sort: oneOf(...Object.keys(SORTS)),
};

const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === '' || (isList(value) && value.length === 0);

/** The filters of a request, or the first refusal. Fields that are not filters (the remote) are left out. */
export function readFilters(opts: unknown): Filters | { error: string; code: string } {
  const input = fieldsIn(opts);
  const filters: Record<string, unknown> = {};
  for (const [key, check] of Object.entries(CHECKS)) {
    const value = input[key];
    if (isEmpty(value)) continue;
    if (!check(value)) return { error: `Not a valid ${key}`, code: 'bad-request' };
    filters[key] = value;
  }
  return filters;
}

/** A value in a query string: percent-encoded, the characters encodeURIComponent leaves (! ' ( ) *) too. */
export const encode = (value: string): string => encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

type Pair = [string, string];

/** A user filter: a name is a username, None and Any are what the id parameter takes. */
function userPairs(name: string, value: string, special: string): Pair[] {
  return SPECIAL.has(value) ? [[special, value]] : [[name, value]];
}

type Param = 'author' | 'assignee' | 'reviewer' | 'labels' | 'milestone' | 'draft' | 'target' | 'search';
const PARAMS: { [K in Param]: (value: NonNullable<Filters[K]>) => Pair[] } = {
  author: (value) => [['author_username', value]],
  assignee: (value) => userPairs('assignee_username', value, 'assignee_id'),
  reviewer: (value) => userPairs('reviewer_username', value, 'reviewer_id'),
  labels: (value) => [['labels', value.map(encode).join(',')]],
  milestone: (value) => [['milestone', value]],
  // `wip` is the name every GitLab knows; sending `draft` as well is a 400 (they exclude each other).
  draft: (value) => [['wip', value]],
  target: (value) => [['target_branch', value]],
  search: (value) => [
    ['search', value],
    ['in', 'title,description'],
  ],
};

const isParam = (key: string): key is Param => key in PARAMS;

/** The pairs of one filter, none when it is not there. */
function pairsOf<K extends Param>(key: K, filters: Pick<Filters, K>): Pair[] {
  const value = filters[key];
  return value === undefined ? [] : PARAMS[key](value);
}

/** The pairs of the filters that have one, in the order of PARAMS. */
function filterPairs(filters: Filters): Pair[] {
  return Object.keys(PARAMS)
    .filter(isParam)
    .flatMap((key) => pairsOf(key, filters));
}

export interface QueryExtra {
  state: MrState;
  page: number;
  perPage: number;
}

/** The query string (`?scope=all&state=…`) of a list: the filters, the sort, the page. Labels are encoded already. */
export function queryOf(filters: Filters, extra: QueryExtra): string {
  const [orderBy, sort] = SORTS[filters.sort ?? 'created-desc'];
  const pairs: Pair[] = [['scope', 'all'], ['state', extra.state], ['order_by', orderBy], ['sort', sort], ['per_page', String(extra.perPage)], ['page', String(extra.page)], ['with_labels_details', 'true'], ...filterPairs(filters)];
  return `?${pairs.map(([key, value]) => [key, key === 'labels' ? value : encode(value)].join('=')).join('&')}`;
}
