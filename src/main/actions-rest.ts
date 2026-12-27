// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view's REST reads through gh: each answer's ETag is remembered, the budget's headers are kept, and
// gh's failures get the view's words.

import * as pr from './pull-requests';
import { textOf } from './actions-checks';
import { cache, keepRate, remember } from './actions-state';
import type { Cached, Failed, GhOpts, Good, HttpAnswer, Pages, Rec, Target } from './actions-types';
import { fieldsIn } from '../common/unknown-values';

export const MAX_PER_PAGE = 100;
const MAX_PAGES = 10; // of 100: workflows, jobs, artifacts, caches
const MAX_CACHED = 400; // answers kept with their ETag

const GH_MISSING = 'The GitHub CLI (gh) is needed for the Actions view. Install it with "brew install gh", then sign in with "gh auth login".';
export const NOT_FOUND = 'GitHub does not know this repository, or your account cannot see it.';

/** gh's words for the Actions view: the pull requests' missing-gh and not-found sentences, reworded. */
export function reword<T extends { ok?: unknown; error?: string; code?: string } | null>(failure: T, notFound = NOT_FOUND): T {
  if (!failure || failure.ok) return failure;
  if (failure.code === 'gh-missing') return { ...failure, error: GH_MISSING };
  if (failure.code === 'not-found') return { ...failure, error: notFound };
  return failure;
}

/** `gh api -i`'s output as { status, headers, body }, or null when it has no status line. */
export function parseHttp(stdout: unknown): HttpAnswer | null {
  const text = textOf(stdout);
  const first = /^HTTP\/[\d.]+ (\d{3})[^\n]*\n/.exec(text);
  if (!first) return null;
  const rest = text.slice(first[0].length);
  let head = rest;
  let body = '';
  const blank = /^\r?\n/.exec(rest) || /\r?\n\r?\n/.exec(rest);
  if (blank) {
    head = rest.slice(0, blank.index);
    body = rest.slice(blank.index + blank[0].length);
  }
  const headers: Record<string, string> = {};
  for (const line of head.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { status: Number(first[1]), headers, body };
}

function noteRate(headers: Record<string, string> | null) {
  if (!headers || (headers['x-ratelimit-resource'] && headers['x-ratelimit-resource'] !== 'core')) return;
  const limit = Number(headers['x-ratelimit-limit']);
  const remaining = Number(headers['x-ratelimit-remaining']);
  const reset = Number(headers['x-ratelimit-reset']);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining)) return;
  keepRate({ limit, remaining, resetAt: Number.isFinite(reset) ? reset * 1000 : null });
}

/** When GitHub answers again: after the wait it asks for, else when the hour's budget is back. */
function retryAt(headers: Record<string, string>): number | null {
  const resetAt = Number(headers['x-ratelimit-reset']) * 1000;
  const retry = Number(headers['retry-after']);
  if (Number.isFinite(retry) && retry > 0) return Date.now() + retry * 1000;
  return Number.isFinite(resetAt) ? resetAt : null;
}

function rateLimited(http: HttpAnswer): Failed {
  const when = retryAt(http.headers);
  const at = when ? new Date(when).toTimeString().slice(0, 5) : null;
  return {
    error: at
      ? `GitHub's limit of requests for this hour is used up. It answers again at ${at}.`
      : 'GitHub is answering too many requests from this account. Try again in a minute.',
    code: 'rate-limited',
    resetAt: when,
  };
}

const isUsedUp = ({ status, headers }: HttpAnswer): boolean =>
  status === 429 || (status === 403 && (headers['x-ratelimit-remaining'] === '0' || !!headers['retry-after']));

function readArgs(target: Target, apiPath: string, accept: string | null, kept: Cached | undefined): string[] {
  const args = ['api', '--hostname', target.host, '-i', apiPath];
  if (accept) args.push('-H', `Accept: ${accept}`);
  if (kept?.etag) args.push('-H', `If-None-Match: ${kept.etag}`);
  return args;
}

const isSuccess = ({ status }: HttpAnswer): boolean => status >= 200 && status < 300;

function freshAnswer(http: HttpAnswer, key: string): Good<{ body: string; fresh: boolean }> {
  if (http.headers.etag) remember(cache, key, { etag: http.headers.etag, body: http.body }, MAX_CACHED);
  return { ok: true, body: http.body, fresh: true };
}

/** What gh's answer says: the remembered one (304), a fresh one (kept with its ETag), the limit, or its failure. */
function answerOf(result: Awaited<ReturnType<typeof pr.run>>, target: Target, key: string, kept: Cached | undefined): Good<{ body: string; fresh: boolean }> | Failed {
  const http = parseHttp(result.stdout);
  if (http) noteRate(http.headers);
  if (http?.status === 304 && kept) {
    remember(cache, key, kept, MAX_CACHED);
    return { ok: true, body: kept.body, fresh: false };
  }
  if (http && isSuccess(http)) return freshAnswer(http, key);
  if (http && isUsedUp(http)) return rateLimited(http);
  return pr.ghFailure({ ...result, code: result.code || 1 }, target);
}

/**
 * One REST read with its ETag: { ok, body, fresh } (fresh: false when GitHub
 * answered 304 and the remembered answer stands), or an error result.
 */
export async function restGet(target: Target, apiPath: string, { accept = null, timeoutMs = pr.READ_TIMEOUT_MS }: GhOpts = {}): Promise<Good<{ body: string; fresh: boolean }> | Failed> {
  const key = `${target.host} ${accept || ''} ${apiPath}`;
  const kept = cache.get(key);
  const args = readArgs(target, apiPath, accept, kept);
  let result: Awaited<ReturnType<typeof pr.run>>;
  try {
    result = await pr.run(args, { timeoutMs });
  } catch (err) {
    return reword(pr.thrownFailure(err));
  }
  return answerOf(result, target, key, kept);
}

interface Json<T> { json: T; fresh: boolean }

export async function restJson<T = Rec>(target: Target, apiPath: string, opts?: GhOpts): Promise<Good<Json<T>> | Failed> {
  const answer = await restGet(target, apiPath, opts);
  if (!answer.ok) return answer;
  try {
    return { ok: true, json: JSON.parse(answer.body) as T, fresh: answer.fresh };
  } catch {
    return { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' };
  }
}

type PageJson<T> = T[] | Partial<Record<string, T[]>> | null;

function listIn<T>(json: PageJson<T>, listKey: string | null): T[] {
  if (Array.isArray(json)) return json;
  return json?.[String(listKey)] || [];
}

function totalIn(json: unknown): number | undefined {
  const count = fieldsIn(json).total_count;
  return typeof count === 'number' && Number.isFinite(count) ? count : undefined;
}

/** Every page of a list (up to MAX_PAGES of 100): { ok, items, total, truncated } or an error result. */
export async function restPages<T = Rec>(target: Target, basePath: string, listKey: string | null, { max = MAX_PAGES }: { max?: number } = {}): Promise<Good<Pages<T>> | Failed> {
  const items: T[] = [];
  let total = 0;
  const separator = basePath.includes('?') ? '&' : '?';
  for (let page = 1; page <= max; page++) {
    const answer = await restJson<PageJson<T>>(target, `${basePath}${separator}per_page=${MAX_PER_PAGE}&page=${page}`);
    if (!answer.ok) return answer;
    const list = listIn(answer.json, listKey);
    total = totalIn(answer.json) ?? items.length + list.length;
    items.push(...list);
    if (list.length < MAX_PER_PAGE || items.length >= total) break;
  }
  return { ok: true, items, total, truncated: items.length < total };
}

export function repoPath(target: Target) {
  return `repos/${target.owner}/${target.repo}`;
}
