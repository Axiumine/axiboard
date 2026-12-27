// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view's Management: the repository's caches, its self-hosted runners and its deployments.

import * as AM from '../../shared/src/actions-model';
import * as pr from './pull-requests';
import { bad, textOf, validInt } from './actions-checks';
import { login, orElse, orEmpty, orNull, present } from './actions-normalize';
import { repoPath, restJson, restPages, reword } from './actions-rest';
import { rateNow } from './actions-state';
import { readRepo, withTarget } from './actions-target';
import type { GhCache, GhRunner, GqlAnswer, GqlDeployment, Target } from './actions-types';

const CACHE_SORTS = ['last_accessed_at', 'created_at', 'size_in_bytes'];
const CACHES_PAGE = 30;

/** Whether `text` holds DEL or a character up to the code `upTo`. */
const hasControl = (text: string, upTo: number): boolean => Array.from(text).some((c) => c === '\x7f' || c.charCodeAt(0) <= upTo);
const isCacheRef = (v: unknown): v is string => typeof v === 'string' && /^refs\/(heads|tags|pull)\/\S{1,250}$/.test(v) && !hasControl(v, 0x20);
const isCacheKey = (v: unknown): boolean => typeof v === 'string' && v.length <= 512 && !hasControl(v, 0x1f);

export function normalizeCache(c: GhCache) {
  return {
    id: c.id,
    key: orEmpty(c.key),
    ref: orEmpty(c.ref),
    version: orEmpty(c.version),
    size: orElse(c.size_in_bytes, 0),
    createdAt: orNull(c.created_at),
    lastAccessedAt: orNull(c.last_accessed_at),
  };
}

interface CacheAsk {
  remote?: string | null;
  ref?: string | null;
  key?: string | null;
  sort?: string;
  direction?: string;
  page?: unknown;
}

function cacheQuery({ remote = null, ref = null, key = null, sort = 'last_accessed_at', direction = 'desc', page = 1 }: CacheAsk) {
  return { remote, ref, key, sort, direction, page };
}

type CacheQuery = ReturnType<typeof cacheQuery>;

/** Why a page of caches cannot be asked for, or null. */
function cacheRefusal({ ref, key, sort, direction }: CacheQuery, pageNo: number): string | null {
  if (!CACHE_SORTS.includes(sort)) return 'Not a way to sort caches';
  if (direction !== 'asc' && direction !== 'desc') return 'Not a direction';
  if (!pageNo) return 'Not a page';
  if (ref !== null && ref !== '' && !isCacheRef(ref)) return 'Not a branch (refs/heads/…)';
  if (key !== null && !isCacheKey(key)) return 'Not a cache key';
  return null;
}

function cacheSearch({ ref, key, sort, direction }: CacheQuery, pageNo: number): string {
  const params = [`per_page=${CACHES_PAGE}`, `page=${pageNo}`, `sort=${sort}`, `direction=${direction}`];
  if (ref) params.push(`ref=${encodeURIComponent(ref)}`);
  if (key) params.push(`key=${encodeURIComponent(key)}`);
  return params.join('&');
}

interface CacheList {
  actions_caches?: (GhCache | null)[];
  total_count?: number;
}
interface CacheUsage {
  active_caches_count?: number;
  active_caches_size_in_bytes?: number;
}

function cachesIn(json: CacheList | null) {
  return {
    caches: (json?.actions_caches || []).filter(present).map((c) => normalizeCache(c)),
    total: json?.total_count || 0,
  };
}

const usageOf = (usage: CacheUsage) => ({ count: orElse(usage.active_caches_count, 0), size: orElse(usage.active_caches_size_in_bytes, 0) });

/**
 * One page of the repository's caches, with what they take together, as the Caches page lists them.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function caches(dir: string, asked: CacheAsk = {}) {
  const query = cacheQuery(asked);
  const pageNo = validInt(query.page, 1, 1000) ?? 0;
  const refusal = cacheRefusal(query, pageNo);
  if (refusal) return bad(refusal);
  const { target, failure } = await withTarget(dir, query.remote);
  if (failure) return failure;
  const [list, usage] = await Promise.all([restJson<CacheList | null>(target, `${repoPath(target)}/actions/caches?${cacheSearch(query, pageNo)}`), restJson<CacheUsage | null>(target, `${repoPath(target)}/actions/cache/usage`)]);
  if (!list.ok) return { ...reword(list), ...pr.targetSummary(target) };
  return {
    ok: true,
    ...pr.targetSummary(target),
    ...cachesIn(list.json),
    page: pageNo,
    perPage: CACHES_PAGE,
    usage: usage.ok && usage.json ? usageOf(usage.json) : null,
    rate: rateNow(),
  };
}

// Idle, Active (running a job) or Offline, as GitHub's Runners page says.
function runnerStatus(r: GhRunner) {
  if (r.status !== 'online') return 'offline';
  return r.busy ? 'active' : 'idle';
}

export function normalizeRunner(r: GhRunner) {
  return {
    id: r.id,
    name: orEmpty(r.name),
    os: orEmpty(r.os),
    status: runnerStatus(r),
    busy: !!r.busy,
    ephemeral: !!r.ephemeral,
    labels: (r.labels || []).filter(present).map((l) => ({ name: l.name || '', custom: l.type === 'custom' })),
  };
}

/**
 * The repository's self-hosted runners: GitHub shows them to its admins only.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function runners(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const info = await readRepo(target);
  if (!info.ok) return info;
  if (!info.repo.isAdmin) return { ok: true, ...pr.targetSummary(target), admin: false, runners: [], total: 0, repo: info.repo };
  const list = await restPages<GhRunner | null>(target, `${repoPath(target)}/actions/runners`, 'runners', { max: 3 });
  if (!list.ok) return { ...reword(list), ...pr.targetSummary(target) };
  return { ok: true, ...pr.targetSummary(target), admin: true, runners: list.items.filter(present).map((r) => normalizeRunner(r)), total: list.total, repo: info.repo, rate: rateNow() };
}

export const DEPLOYMENTS_QUERY = `query($owner: String!, $repo: String!, $envs: [String!], $after: String) {
  repository(owner: $owner, name: $repo) {
    environments(first: 100) { totalCount nodes { databaseId name } }
    deployments(first: 30, after: $after, environments: $envs, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        databaseId environment state task description commitOid createdAt updatedAt
        ref { name }
        creator { login }
        latestStatus { state description logUrl environmentUrl createdAt }
      }
    }
  }
}`;

export function normalizeDeployment(d: GqlDeployment) {
  const status = d.latestStatus || {};
  return {
    id: d.databaseId,
    environment: orEmpty(d.environment),
    state: textOf(d.state).toLowerCase(), // active, inactive, in_progress, queued, pending, waiting, success, failure, error, destroyed, abandoned
    task: orEmpty(d.task),
    description: orEmpty(d.description),
    sha: orEmpty(d.commitOid),
    ref: orEmpty(d.ref?.name),
    creator: login(d.creator),
    createdAt: orNull(d.createdAt),
    updatedAt: orNull(d.updatedAt),
    status: textOf(status.state).toLowerCase(),
    statusDescription: orEmpty(status.description),
    logUrl: orEmpty(status.logUrl),
    environmentUrl: orEmpty(status.environmentUrl),
    // A log on GitHub Actions opens in the Actions view itself.
    actions: AM.parseActionsUrl(orEmpty(status.logUrl)),
  };
}

interface DeploymentsRepository {
  environments?: { nodes?: ({ databaseId?: number; name?: string } | null)[] } | null;
  deployments?: { totalCount?: number; pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }; nodes?: (GqlDeployment | null)[] } | null;
}

function environmentsOf(repository: DeploymentsRepository, list: ReturnType<typeof normalizeDeployment>[]) {
  return (repository.environments?.nodes || []).filter(present).map((e) => ({
    id: e.databaseId,
    name: e.name,
    active: list.find((d) => d.environment === e.name && d.state === 'active') || null,
  }));
}

function nextPageOf(pageInfo: { hasNextPage?: boolean; endCursor?: string | null } | undefined) {
  return { hasNextPage: !!pageInfo?.hasNextPage, endCursor: pageInfo?.endCursor || null };
}

function deploymentsPage(repository: DeploymentsRepository) {
  const connection = repository.deployments || {};
  const list = (connection.nodes || []).filter(present).map((d) => normalizeDeployment(d));
  return {
    environments: environmentsOf(repository, list),
    deployments: list,
    totalCount: connection.totalCount || 0,
    ...nextPageOf(connection.pageInfo),
  };
}

interface DeploymentsAsk {
  remote?: string | null;
  environment?: string | null;
  after?: string | null;
}

function deploymentsQuery({ remote = null, environment = null, after = null }: DeploymentsAsk) {
  return { remote, environment, after };
}

const isEnvironment = (v: unknown): boolean => typeof v === 'string' && !!v && v.length <= 255;

async function readDeployments(target: Target, environment: string | null, after: string | null) {
  const variables = { owner: target.owner, repo: target.repo, envs: environment ? [environment] : null, after: after || null };
  return (await pr.graphql(target, DEPLOYMENTS_QUERY, variables)) as GqlAnswer<{ repository: DeploymentsRepository }>;
}

/**
 * The Deployments page: the environments, each with its latest active
 * deployment among those read, and the deployments newest first (of one
 * environment, or all), 30 at a time.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function deployments(dir: string, asked: DeploymentsAsk = {}) {
  const { remote, environment, after } = deploymentsQuery(asked);
  if (environment !== null && !isEnvironment(environment)) return bad('Not an environment');
  if (!pr.validCursor(after)) return bad('Not a page cursor');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const answer = await readDeployments(target, environment, after);
  if (!answer.ok) return { ...reword(answer), ...pr.targetSummary(target) };
  return { ok: true, ...pr.targetSummary(target), ...deploymentsPage(answer.data.repository) };
}
