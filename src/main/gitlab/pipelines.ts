// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipelines.ts — the Pipelines view's list: a project's pipelines on a page, filtered by status, ref, source and
// user, as GitLab's own list shows them. GitLab's list gives little of each pipeline (no user, no duration), so
// each one on the page is read once more, six at a time, and the answer is kept: a pipeline that has not changed
// since (its `updated_at`) is never read again.

import { projectEndpoint, restGet } from './api';
import {
  Remembered, flag, isRef, mapLimit, num, pageOf, personOf, queryOf, rec, str, textOrNull,
} from './pipelines-common';
import type { Failed, Person } from './pipelines-common';
import { targetFor } from './pipelines-target';
import type { Target } from './api';

/** One pipeline, as the list and the pipeline's page draw it. */
export interface PipelineRow {
  id: number;
  iid: number | null;
  projectId: number | null;
  sha: string;
  ref: string;
  tag: boolean;
  status: string;
  source: string;
  name: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Seconds, once GitLab has said. */
  duration: number | null;
  queuedDuration: number | null;
  coverage: string | null;
  user: Person | null;
  /** The merge request a merge request pipeline runs for. */
  mrIid: number | null;
  webUrl: string | null;
  yamlErrors: string | null;
}

const PIPELINES_PER_PAGE = 25;
const DETAIL_AT_ONCE = 6;
const STATUSES = new Set(['created', 'waiting_for_resource', 'preparing', 'pending', 'running', 'success', 'failed', 'canceling', 'canceled', 'skipped', 'manual', 'scheduled']);
const SOURCE = /^[a-z][a-z_]{0,59}$/;
const USERNAME = /^[\w.-]{1,255}$/;
const MR_REF = /^refs\/merge-requests\/(\d+)\/(?:head|merge)$/;
const known = new Remembered<PipelineRow>(Number.POSITIVE_INFINITY, 400);

/** Forget the pipelines read (tests). */
export function resetPipelines(): void {
  known.clear();
}

/** The merge request a ref names (refs/merge-requests/12/head), or null. */
export function mrOfRef(ref: string): number | null {
  const m = MR_REF.exec(ref);
  return m?.[1] ? Number(m[1]) : null;
}

/** A pipeline as GitLab's REST gives it (the list's short form or the whole one), as a row. */
export function normalizePipeline(raw: unknown): PipelineRow | null {
  const p = rec(raw);
  const id = num(p.id);
  if (id === null) return null;
  const ref = str(p.ref);
  const yaml = p.yaml_errors;
  return {
    id,
    iid: num(p.iid),
    projectId: num(p.project_id),
    sha: str(p.sha),
    ref,
    tag: flag(p.tag),
    status: str(p.status),
    source: str(p.source),
    name: textOrNull(p.name),
    createdAt: textOrNull(p.created_at),
    updatedAt: textOrNull(p.updated_at),
    startedAt: textOrNull(p.started_at),
    finishedAt: textOrNull(p.finished_at),
    duration: num(p.duration),
    queuedDuration: num(p.queued_duration),
    coverage: textOrNull(p.coverage),
    user: personOf(p.user),
    mrIid: mrOfRef(ref),
    webUrl: textOrNull(p.web_url),
    yamlErrors: typeof yaml === 'string' && yaml ? yaml : null,
  };
}

/** The filters of a list the caller may send, each checked; one that is not valid is left out. */
export function filtersOf(opts: unknown): { status: string; ref: string; source: string; username: string } {
  const o = rec(opts);
  return {
    status: typeof o.status === 'string' && STATUSES.has(o.status) ? o.status : '',
    ref: isRef(o.ref) ? o.ref : '',
    source: typeof o.source === 'string' && SOURCE.test(o.source) ? o.source : '',
    username: typeof o.username === 'string' && USERNAME.test(o.username) && !o.username.includes('..') ? o.username : '',
  };
}

const keyOf = (target: Target, row: PipelineRow): string => `${target.host}/${target.path}/${row.id}@${row.updatedAt ?? ''}`;

/** A pipeline of the list with what the whole one says; the short form when the whole one cannot be read. */
async function whole(target: Target, row: PipelineRow): Promise<PipelineRow> {
  const key = keyOf(target, row);
  const kept = known.get(key);
  if (kept) return kept;
  const answer = await restGet(target, projectEndpoint(target, `/pipelines/${row.id}`));
  const detailed = answer.ok ? normalizePipeline(answer.json) : null;
  if (!detailed) return row;
  known.set(key, detailed);
  return detailed;
}

/** What a page of the list answers. */
export interface PipelineList {
  ok: true;
  items: PipelineRow[];
  page: number;
  nextPage: number | null;
}

/** A page of the project's pipelines, newest first: { ok, items, page, nextPage } or { error, code }. */
export async function list(dir: string, opts: unknown = {}): Promise<PipelineList | Failed> {
  const { target, failure } = await targetFor(dir, textOrNull(rec(opts).remote));
  if (failure) return failure;
  const page = pageOf(rec(opts).page);
  const query = queryOf({ per_page: PIPELINES_PER_PAGE, page, order_by: 'id', sort: 'desc', ...filtersOf(opts) });
  const answer = await restGet(target, projectEndpoint(target, `/pipelines?${query}`));
  if (!answer.ok) return answer;
  const rows = (Array.isArray(answer.json) ? answer.json : []).map(normalizePipeline).filter((row): row is PipelineRow => row !== null);
  const items = await mapLimit(rows, DETAIL_AT_ONCE, row => whole(target, row));
  return { ok: true, items, page, nextPage: answer.nextPage };
}
