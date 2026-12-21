// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-detail.ts — what a merge request's page shows, one part at a time so the page opens quickly:
// the overview (the merge request, its discussions, its approvals), its commits, its changed files with their diffs,
// its pipelines and the jobs of a pipeline. Each part is `{ ok, part, … }` or `{ error, code }`.

import { projectEndpoint, restGet } from './api';
import type { Target } from './api';
import type { GlabError } from './glab';
import { approvalsOf, commitOf, fileOf, headOf, jobOf, pipelineViewOf } from './merge-request-head';
import { timelineOf } from './merge-request-notes';
import { baseOf, labelsOf } from './merge-request-shapes';
import { currentUser, targetFor, targetSummary } from './mr-target';
import type { TargetOutcome } from './mr-target';
import { bool, dig, rows } from '../gql-read';
import type { Node } from '../gql-read';
import { fieldsIn, isWhole } from '../../common/unknown-values';

/** The most pages read of a long list (a hundred entries each); the answer says when there was more. */
export const MAX_PAGES = 5;
const MAX_JOB_PAGES = 3;

const PARTS = ['overview', 'commits', 'changes', 'pipelines', 'jobs'] as const;
type Part = (typeof PARTS)[number];

export interface DetailOptions {
  remote?: string | null;
  iid?: unknown;
  part?: unknown;
  pipeline?: unknown;
}

const isId = (value: unknown): value is number => isWhole(value) && Number.isSafeInteger(value) && value > 0;
const isPart = (value: unknown): value is Part => (PARTS as readonly unknown[]).includes(value);

const mrEndpoint = (target: Target, iid: number, rest = ''): string => projectEndpoint(target, `/merge_requests/${iid}${rest}`);

/** Every entry of a list GitLab pages (a hundred at a time), up to `maxPages` pages. */
async function readPages(target: Target, endpoint: string, maxPages = MAX_PAGES): Promise<{ items: Node[]; truncated: boolean } | GlabError> {
  const items: Node[] = [];
  let page = 1;
  for (;;) {
    const answer = await restGet(target, `${endpoint}?per_page=100&page=${page}`);
    if ('error' in answer) return answer;
    items.push(...rows(answer.json));
    if (answer.nextPage === null) return { items, truncated: false };
    if (page >= maxPages) return { items, truncated: true };
    page = answer.nextPage;
  }
}

/** The labels of the merge request with their colours: the list gives them with details, the page's own call does not. */
async function labelsWithColours(target: Target, iid: number) {
  const answer = await restGet(target, projectEndpoint(target, `/merge_requests?iids[]=${iid}&with_labels_details=true&per_page=1`));
  if ('error' in answer) return null;
  const labels = labelsOf(dig(rows(answer.json)[0], 'labels'));
  return labels.length ? labels : null;
}

async function overview(target: Target, iid: number) {
  const base = baseOf(target.host);
  const [mr, discussions, approvals, labels, me] = await Promise.all([
    restGet(target, mrEndpoint(target, iid)),
    readPages(target, mrEndpoint(target, iid, '/discussions')),
    restGet(target, mrEndpoint(target, iid, '/approvals')),
    labelsWithColours(target, iid),
    currentUser(target.host),
  ]);
  if ('error' in mr) return mr;
  const head = headOf(fieldsIn(mr.json), base);
  if (labels) head.labels = labels;
  const timeline = 'error' in discussions
    ? { items: [], truncated: false, error: discussions.error }
    : { items: timelineOf(discussions.items, me, base), truncated: discussions.truncated, error: null };
  return { ok: true as const, part: 'overview' as const, head, timeline, approvals: 'error' in approvals ? null : approvalsOf(approvals.json, base), me };
}

async function commits(target: Target, iid: number) {
  const pages = await readPages(target, mrEndpoint(target, iid, '/commits'));
  if ('error' in pages) return pages;
  return { ok: true as const, part: 'commits' as const, commits: pages.items.map(commitOf), truncated: pages.truncated };
}

/** The changed files: the diffs endpoint (GitLab 15.7 and later), else the older changes one. */
async function changes(target: Target, iid: number) {
  const pages = await readPages(target, mrEndpoint(target, iid, '/diffs'));
  if (!('error' in pages)) return { ok: true as const, part: 'changes' as const, files: pages.items.map(fileOf), truncated: pages.truncated };
  if (pages.code !== 'not-found') return pages;
  const old = await restGet(target, mrEndpoint(target, iid, '/changes'));
  if ('error' in old) return old;
  return { ok: true as const, part: 'changes' as const, files: rows(dig(old.json, 'changes')).map(fileOf), truncated: bool(dig(old.json, 'overflow')) };
}

async function pipelines(target: Target, iid: number) {
  const answer = await restGet(target, `${mrEndpoint(target, iid, '/pipelines')}?per_page=50`);
  if ('error' in answer) return answer;
  const list = rows(answer.json).map(pipelineViewOf).filter(item => item !== null);
  return { ok: true as const, part: 'pipelines' as const, pipelines: list };
}

async function jobs(target: Target, pipeline: number) {
  const pages = await readPages(target, projectEndpoint(target, `/pipelines/${pipeline}/jobs`), MAX_JOB_PAGES);
  if ('error' in pages) return pages;
  return { ok: true as const, part: 'jobs' as const, pipeline, jobs: pages.items.map(jobOf), truncated: pages.truncated };
}

function readPart(part: Part, target: Target, id: number) {
  if (part === 'jobs') return jobs(target, id);
  if (part === 'overview') return overview(target, id);
  if (part === 'commits') return commits(target, id);
  return part === 'changes' ? changes(target, id) : pipelines(target, id);
}

/** One part of a merge request's page: the merge request's iid, or for the jobs the pipeline's id. */
export async function detail(dir: string, opts: DetailOptions = {}) {
  const part = opts.part ?? 'overview';
  if (!isPart(part)) return { error: 'Not a part of a merge request', code: 'bad-request' };
  const id = part === 'jobs' ? opts.pipeline : opts.iid;
  if (!isId(id)) return { error: part === 'jobs' ? 'Not a pipeline' : 'Not a merge request', code: 'bad-request' };
  const found: TargetOutcome = await targetFor(dir, opts.remote ?? null);
  if (found.failure) return found.failure;
  return { ...await readPart(part, found.target, id), ...targetSummary(found.target) };
}
