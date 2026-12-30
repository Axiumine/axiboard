// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actions.js — the Git tab's Actions view: GitHub Actions as the Actions tab
// of a repository on github.com shows it, read through the GitHub CLI.
//
// Everything goes through pull-requests.js: the same gh (the one installed on
// the computer, else the one the app carries), the same choice of remote, the
// same error words. What this module reads:
//
//   - the workflows (the sidebar) and the repository's permission for the
//     account, so the view offers only what GitHub would let it do;
//   - a page of runs, of every workflow or of one, with the search box's
//     qualifiers as the REST API's filters (actions-model.js parses them);
//   - one run (or one of its attempts): its jobs and their steps, artifacts,
//     annotations, the deployments waiting for a review and the concurrency
//     group it waits in, and the jobs of its workflow file at the run's commit
//     for the graph;
//   - one job with its annotations, the log of one of its steps (GitHub gives
//     a step's log as soon as the step has finished, while the job still
//     runs) and the log of the whole job;
//   - a workflow file at a commit or a branch, parsed: its jobs and needs, its
//     "Run workflow" inputs, its schedule; the branches and tags for "Use
//     workflow from", the environments for an environment input;
//   - Management: caches, the repository's self-hosted runners, deployments.
//
// REST reads run `gh api -i` and remember each answer's ETag: asked again,
// GitHub answers 304 Not Modified when nothing changed, which costs nothing
// from the account's hourly budget (gh exits 1 on a 304; the status line says
// what happened). The budget's headers are kept, so the view can slow down
// before GitHub stops answering. Only validated numbers, file names and
// encoded filter values reach gh's arguments; nothing else.
//
// This module has what the view asks for most: the workflows, the runs, a job
// and its logs, a workflow file, "Run workflow" and the branches. Its parts:
// actions-rest (gh's REST reads), actions-run (one run), actions-manage
// (Management), actions-yaml (workflow files), actions-normalize and the rest.

import * as AM from '../../shared/src/actions-model';
import type { DispatchField } from '../../shared/src/actions-model';
import * as pr from './pull-requests';
import * as detail from './pull-request-detail';
import { bad, isRef, isWorkflowPath, validId, validInt, workflowArg } from './actions-checks';
import { normalizeAnnotation, normalizeJob, normalizeRun, normalizeWorkflow, present } from './actions-normalize';
import { MAX_PER_PAGE, NOT_FOUND, repoPath, restGet, restJson, restPages, reword } from './actions-rest';
import { logs, rateNow, remember } from './actions-state';
import { readRepo, withTarget } from './actions-target';
import type { GhAnnotation, GhJob, GhRun, GhWorkflow, GqlAnswer, GqlRefs, ParsedWorkflow, Target } from './actions-types';
import { workflowFileAt } from './actions-yaml';

export const RUNS_PAGE = 25; // what GitHub's run list shows per page
const MAX_RUN_PAGE = 1000;
const MAX_LOGS = 120; // finished step logs kept
const MAX_QUERY = 200;

/** The sidebar: every workflow of the repository, and what the account may do there. */
export async function workflows(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const [info, list, lockfile] = await Promise.all([
    readRepo(target),
    restPages<GhWorkflow>(target, `${repoPath(target)}/actions/workflows`, 'workflows'),
    // Management's Lockfile, when the repository has one (workflow lockfiles, GitHub 2026-10).
    restGet(target, `${repoPath(target)}/contents/.github/workflows/actions.lock`, { accept: 'application/vnd.github.object' }),
  ]);
  if (!info.ok) return { ...info, ...pr.targetSummary(target) };
  if (!list.ok) return { ...reword(list), ...pr.targetSummary(target) };
  return {
    ok: true,
    ...pr.targetSummary(target),
    repo: info.repo,
    workflows: AM.sortWorkflows(list.items.map(normalizeWorkflow).filter((w) => w.state !== 'deleted')),
    lockfile: !!lockfile.ok,
    totalCount: list.total,
    truncated: list.truncated,
    rate: rateNow(),
  };
}

// --- Runs ---

/**
 * The workflow `workflow:` names, by name or file, from the sidebar's list;
 * null when there is none.
 */
async function workflowNamed(target: Target, name: string) {
  const list = await restPages<GhWorkflow>(target, `${repoPath(target)}/actions/workflows`, 'workflows');
  if (!list.ok) return list;
  const wanted = String(name).toLowerCase();
  const found = list.items.find((w) => String(w.name || '').toLowerCase() === wanted) || list.items.find((w) => AM.fileName(w.path).toLowerCase() === wanted);
  return { ok: true as const, id: found ? found.id : null };
}

/**
 * One page of runs, newest first: of the workflow `workflowId` (an id or a
 * file name) or of all of them, filtered by the search box's qualifiers.
 * The free words are left to the view (`text`): the API has no text search.
 */
export async function runs(dir: string, { remote = null, workflowId = null, page = 1, perPage = RUNS_PAGE, query = '' }: { remote?: string | null; workflowId?: unknown; page?: unknown; perPage?: unknown; query?: unknown } = {}) {
  const pageNo = validInt(page, 1, MAX_RUN_PAGE);
  if (!pageNo) return bad('Not a page');
  const size = validInt(perPage, 1, MAX_PER_PAGE);
  if (!size) return bad('A page holds 1 to 100 runs');
  if (typeof query !== 'string' || query.length > MAX_QUERY) return bad('Not a search');
  let workflow = workflowId === null || workflowId === undefined || workflowId === '' ? null : workflowArg(workflowId);
  if (workflowId && !workflow) return bad('Not a workflow');
  const parsed = AM.parseQuery(query);
  const filters = AM.runFilters(parsed);
  if (filters.error !== undefined) return bad(filters.error);
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const summary = pr.targetSummary(target);
  if (!workflow && filters.workflow) {
    const named = await workflowNamed(target, filters.workflow);
    if (!named.ok) return { ...reword(named), ...summary };
    if (!named.id) return { ok: true, ...summary, page: pageNo, perPage: size, total: 0, runs: [], text: parsed.text, notice: `No workflow is named "${filters.workflow}".`, rate: rateNow() };
    workflow = String(named.id);
  }
  const params = [`per_page=${size}`, `page=${pageNo}`];
  for (const [key, value] of Object.entries(filters.params)) params.push(`${key}=${encodeURIComponent(value)}`);
  const base = workflow ? `${repoPath(target)}/actions/workflows/${encodeURIComponent(workflow)}/runs` : `${repoPath(target)}/actions/runs`;
  const answer = await restJson<{ workflow_runs?: GhRun[]; total_count?: number }>(target, `${base}?${params.join('&')}`);
  if (!answer.ok) return { ...reword(answer, workflow ? 'GitHub does not know this workflow, or your account cannot see it.' : NOT_FOUND), ...summary };
  const list = (answer.json && answer.json.workflow_runs) || [];
  return {
    ok: true,
    ...summary,
    workflowId: workflow ? validId(workflow) || workflow : null,
    page: pageNo,
    perPage: size,
    total: (answer.json && answer.json.total_count) || 0,
    runs: list.map((r) => normalizeRun(r, target)),
    text: parsed.text,
    fresh: answer.fresh,
    rate: rateNow(),
  };
}

// --- One job ---

/** A job with its steps and annotations, as its page shows it. */
export async function job(dir: string, { remote = null, jobId }: { remote?: string | null; jobId?: unknown } = {}) {
  const id = validId(jobId);
  if (!id) return bad('Not a job');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const [jobAnswer, annotations] = await Promise.all([restJson<GhJob>(target, `${repoPath(target)}/actions/jobs/${id}`), restPages<GhAnnotation | null>(target, `${repoPath(target)}/check-runs/${id}/annotations`, null, { max: 3 })]);
  if (!jobAnswer.ok) return { ...reword(jobAnswer, 'GitHub does not know this job, or your account cannot see it.'), ...pr.targetSummary(target) };
  return {
    ok: true,
    ...pr.targetSummary(target),
    job: normalizeJob(jobAnswer.json),
    annotations: annotations.ok ? annotations.items.filter(present).map(normalizeAnnotation) : [],
    rate: rateNow(),
  };
}

/**
 * The log of one step of a job, with its timestamps: GitHub gives it once the
 * step has finished, even while later steps still run. A finished step's log
 * does not change, so it is kept.
 */
export async function stepLog(dir: string, { remote = null, jobId, step }: { remote?: string | null; jobId?: unknown; step?: unknown } = {}) {
  const id = validId(jobId);
  if (!id) return bad('Not a job');
  const number = validInt(step, 1, 1000);
  if (!number) return bad('Not a step');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const key = `${target.host}/${target.owner}/${target.repo}/${id}/${number}`;
  const kept = logs.get(key);
  if (kept) return { ok: true, jobId: id, step: number, ...kept };
  let result: Awaited<ReturnType<typeof detail.readLog>>;
  try {
    result = await detail.readLog(target, `${repoPath(target)}/actions/jobs/${id}/steps/${number}/logs`);
  } catch (err) {
    return reword(pr.thrownFailure(err));
  }
  if (result.code !== 0) {
    const failed = pr.ghFailure(result, target);
    if (failed.code === 'not-found') return { error: 'This step has not finished yet: GitHub gives its log once it has.', code: 'not-found', pending: true };
    return reword(failed);
  }
  const log = detail.cleanLog(result.stdout, detail.MAX_LOG_BYTES, { timestamps: true });
  remember(logs, key, log, MAX_LOGS);
  return { ok: true, jobId: id, step: number, ...log };
}

/** The log of a whole job, with its timestamps (for Download log and the raw view). */
export async function jobLog(dir: string, { remote = null, jobId }: { remote?: string | null; jobId?: unknown } = {}) {
  const answer = await detail.jobLog(dir, { remote, jobId, timestamps: true });
  return reword(answer, 'GitHub has no log of this job, or not yet: a log comes once the job has finished.');
}

// --- Workflow files ---

/** A workflow file as the run's "Workflow file" page or "View workflow file" shows it. */
export async function workflowFile(dir: string, { remote = null, path: filePath, ref }: { remote?: string | null; path?: unknown; ref?: unknown } = {}) {
  if (!isWorkflowPath(filePath)) return bad('Not a workflow file');
  if (!isRef(ref)) return bad('Not a branch, tag or commit');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const file = await workflowFileAt(target, filePath, ref);
  if (!file.ok && file.code !== 'bad-workflow') return file;
  return { ok: true, path: filePath, ref, text: file.text || '', parsed: file.ok ? file.parsed : null, error: file.ok ? null : file.error };
}

/**
 * What "Run workflow" offers for a workflow at a branch or tag: its fields,
 * the environments for an environment input, and whether it can run at all
 * (workflow_dispatch in the file, the workflow active).
 */
export async function dispatchForm(dir: string, { remote = null, workflowId, ref = null }: { remote?: string | null; workflowId?: unknown; ref?: string | null } = {}) {
  const workflow = workflowArg(workflowId);
  if (!workflow) return bad('Not a workflow');
  if (ref !== null && ref !== undefined && !isRef(ref)) return bad('Not a branch or tag');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const [info, wf] = await Promise.all([readRepo(target), restJson<GhWorkflow>(target, `${repoPath(target)}/actions/workflows/${encodeURIComponent(workflow)}`)]);
  if (!info.ok) return info;
  if (!wf.ok) return reword(wf, 'GitHub does not know this workflow, or your account cannot see it.');
  const meta = normalizeWorkflow(wf.json);
  const chosen = ref || info.repo.defaultBranch;
  const answer = { ok: true as const, workflow: meta, ref: chosen, defaultBranch: info.repo.defaultBranch, canWrite: info.repo.canWrite, fields: [] as DispatchField[], environments: [] as string[], events: [] as string[], schedule: [] as ParsedWorkflow['schedule'], available: false, reason: '' };
  if (meta.dynamic) return { ...answer, reason: 'GitHub runs this workflow itself: it has no file to run by hand.' };
  if (!chosen) return { ...answer, reason: 'The repository has no default branch.' };
  const file = await workflowFileAt(target, meta.path, chosen);
  if (!file.ok) return { ...answer, reason: file.error };
  answer.events = file.parsed.events;
  answer.schedule = file.parsed.schedule;
  if (!file.parsed.dispatch) return { ...answer, reason: `${meta.file} at ${chosen} has no workflow_dispatch trigger.` };
  answer.fields = file.parsed.dispatch;
  answer.available = meta.state === 'active';
  if (!answer.available) answer.reason = 'The workflow is disabled: enable it to run it.';
  if (answer.fields.some((f) => f.type === 'environment')) {
    const envs = await restJson<{ environments?: ({ name?: string } | null)[] }>(target, `${repoPath(target)}/environments?per_page=100`);
    if (envs.ok)
      answer.environments = ((envs.json && envs.json.environments) || [])
        .filter(present)
        .map((e) => e.name)
        .filter((n): n is string => !!n);
  }
  return answer;
}

export const REFS_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    defaultBranchRef { name }
    heads: refs(refPrefix: "refs/heads/", first: 50, query: $query, orderBy: { field: ALPHABETICAL, direction: ASC }) { totalCount nodes { name } }
    tags: refs(refPrefix: "refs/tags/", first: 50, query: $query, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) { totalCount nodes { name } }
  }
}`;

/** The branches and tags matching `query`, for "Use workflow from" and the Branch filter. */
export async function refs(dir: string, { remote = null, query = null }: { remote?: string | null; query?: unknown } = {}) {
  if (query !== null && query !== undefined && (typeof query !== 'string' || query.length > MAX_QUERY)) return bad('Not a search');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const answer = (await pr.graphql(target, REFS_QUERY, { owner: target.owner, repo: target.repo, query: query || null })) as GqlAnswer<{ repository: { defaultBranchRef?: { name?: string } | null; heads?: GqlRefs; tags?: GqlRefs } }>;
  if (!answer.ok) return reword(answer);
  const repository = answer.data.repository;
  const names = (connection?: GqlRefs) =>
    ((connection && connection.nodes) || [])
      .filter(present)
      .map((n) => n.name)
      .filter((n): n is string => !!n);
  const defaultBranch = (repository.defaultBranchRef && repository.defaultBranchRef.name) || null;
  const branches = names(repository.heads);
  if (defaultBranch && !branches.includes(defaultBranch) && (!query || defaultBranch.toLowerCase().includes(String(query).toLowerCase()))) branches.unshift(defaultBranch);
  return { ok: true, defaultBranch, branches, tags: names(repository.tags) };
}

export { isRef } from './actions-checks';
/** @public The tests read these from here, by a path knip does not follow. */
export { validId, validInt, workflowArg } from './actions-checks';
/** @public The tests read these from here, by a path knip does not follow. */
export { ANNOTATIONS_QUERY } from './actions-annotations';
export { caches, deployments, runners } from './actions-manage';
/** @public The tests read these from here, by a path knip does not follow. */
export { DEPLOYMENTS_QUERY, normalizeCache, normalizeDeployment, normalizeRunner } from './actions-manage';
/** @public The tests read these from here, by a path knip does not follow. */
export { normalizeAnnotation, normalizeArtifact, normalizeJob, normalizePending, normalizeRun } from './actions-normalize';
export { repoPath, restJson, restPages, reword } from './actions-rest';
/** @public The tests read these from here, by a path knip does not follow. */
export { parseHttp, restGet } from './actions-rest';
export { run } from './actions-run';
/** @public The tests read these from here, by a path knip does not follow. */
export { RUN_RETRY } from './actions-run';
export { rateNow } from './actions-state';
/** @public The tests read these from here, by a path knip does not follow. */
export { resetCaches } from './actions-state';
export { withTarget } from './actions-target';
/** @public The tests read these from here, by a path knip does not follow. */
export { REPO_QUERY } from './actions-target';
/** @public The tests read these from here, by a path knip does not follow. */
export { parseWorkflow } from './actions-yaml';
