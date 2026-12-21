// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipelines-common.ts — what the Pipelines view's modules share: reading a loosely shaped REST answer, the
// people it names, the ids and refs a caller may pass on, several pages read as one, and a bounded fan-out.

import { restGet } from './api';
import type { RestResult } from './api';
import type { GlabError } from './glab';
import { isList, isObject, present } from '../../common/unknown-values';

export type Rec = Record<string, unknown>;

/** An error result, in words the view shows as they are. */
export type Failed = GlabError | { ok?: false; error: string; code: string };

export const rec = (value: unknown): Rec => (isObject(value) && !isList(value) ? value : {});
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const str = (value: unknown): string => (typeof value === 'string' ? value : '');
export const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
export const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
export const flag = (value: unknown): boolean => value === true;

/** A positive whole number, the id of a pipeline, a job or a schedule. */
export const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function hasControl(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** A branch, a tag or a commit name a caller may pass: plain characters, never something that reads as an option. */
export const isRef = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 255 && !value.startsWith('-') && !value.includes('..')
  && !hasControl(value) && !/[~^:?*[\\]/.test(value) && !value.endsWith('/') && !value.endsWith('.lock');

/** A person GitLab names: the login, the display name, the picture and the page. */
export interface Person {
  username: string;
  name: string;
  avatarUrl: string | null;
  webUrl: string | null;
}

/** A user of a GitLab answer as a Person, or null for none. */
export function personOf(raw: unknown): Person | null {
  const user = rec(raw);
  const username = str(user.username);
  if (!username) return null;
  return { username, name: str(user.name) || username, avatarUrl: textOrNull(user.avatar_url), webUrl: textOrNull(user.web_url) };
}

/** The page number a view asks for: a whole number from 1 to 1000, else the first page. */
export function pageOf(value: unknown): number {
  const page = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1;
}

/** The query text of `pairs`, those with a value: `a=1&b=x%20y`. */
export function queryOf(pairs: Record<string, string | number | null | undefined>): string {
  return Object.entries(pairs)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');
}

/** What a read of several pages gives: every item, and the page after the last one read, if any. */
export interface Pages {
  ok: true;
  items: unknown[];
  nextPage: number | null;
}

/** `endpoint` (which has a query already) read page after page, up to `max` pages of what GitLab sends. */
export async function readPages(host: string, endpoint: string, max: number): Promise<Pages | Failed> {
  const items: unknown[] = [];
  let page: number | null = 1;
  while (page !== null && page <= max) {
    const answer: RestResult<unknown> = await restGet({ host }, `${endpoint}&page=${page}`);
    if (!answer.ok) return answer;
    items.push(...arr(answer.json));
    page = answer.nextPage;
  }
  return { ok: true, items, nextPage: page };
}

/** `fn` over `items`, at most `limit` at a time, the answers in the order of the items. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  const queue = [...items.entries()];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [at, item] = next;
      out[at] = await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** A value kept for a while: `ttlMs` after it was made, and at most `max` of them. */
export class Remembered<V> {
  private readonly map = new Map<string, { at: number; value: V }>();
  private readonly ttlMs: number;
  private readonly max: number;

  constructor(ttlMs: number, max: number) {
    this.ttlMs = ttlMs;
    this.max = max;
  }

  get(key: string, now = Date.now()): V | undefined {
    const entry = this.map.get(key);
    return entry && now - entry.at < this.ttlMs ? entry.value : undefined;
  }

  set(key: string, value: V, now = Date.now()): void {
    this.map.delete(key);
    this.map.set(key, { at: now, value });
    if (this.map.size > this.max) this.map.delete(present(this.map.keys().next().value, 'oldest entry'));
  }
}
