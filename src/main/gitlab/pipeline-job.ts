// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-job.ts — a job of a pipeline: what the job's page shows of it (its state, runner, artifacts and
// commit) and its log. A log can be long: the app keeps its last 2 MB, cut at a line.

import { projectEndpoint, restGet } from './api';
import { ACTION_TIMEOUT_MS } from './glab';
import { getBytes } from './pipeline-raw';
import { arr, flag, isId, num, personOf, rec, str, textOrNull } from './pipelines-common';
import type { Failed, Person } from './pipelines-common';
import { targetFor } from './pipelines-target';

export interface ArtifactFile {
  fileType: string;
  filename: string;
  size: number | null;
}

export interface JobRunner {
  id: number | null;
  description: string;
  shared: boolean;
  online: boolean;
}

/** A job, as a card of its stage and as its page's head draw it. */
export interface JobRow {
  id: number;
  name: string;
  stage: string;
  status: string;
  allowFailure: boolean;
  createdAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  duration: number | null;
  queuedDuration: number | null;
  coverage: number | null;
  webUrl: string | null;
  failureReason: string | null;
  tags: string[];
  runner: JobRunner | null;
  user: Person | null;
  /** The files the job keeps, but its log. */
  artifacts: ArtifactFile[];
  /** Whether the zip of all of them can be downloaded. */
  hasArchive: boolean;
  artifactsExpireAt: string | null;
  erasedAt: string | null;
  pipelineId: number | null;
  ref: string;
  /** What a downstream pipeline of a bridge job is, when this is one (see pipeline-detail.ts). */
  downstream: Downstream | null;
}

export interface Downstream {
  id: number;
  projectId: number | null;
  status: string;
  ref: string;
  sha: string;
  webUrl: string | null;
}

export const LOG_KEEP_BYTES = 2 * 1024 * 1024;
const LOG_TIMEOUT_MS = ACTION_TIMEOUT_MS;

function artifactOf(raw: unknown): ArtifactFile {
  const a = rec(raw);
  return { fileType: str(a.file_type), filename: str(a.filename), size: num(a.size) };
}

function runnerOf(raw: unknown): JobRunner | null {
  const r = rec(raw);
  if (!Object.keys(r).length) return null;
  return { id: num(r.id), description: str(r.description), shared: flag(r.is_shared), online: flag(r.online) };
}

/** A job of GitLab's REST answers (a pipeline's jobs, one job) as a row. */
export function normalizeJob(raw: unknown): JobRow | null {
  const j = rec(raw);
  const id = num(j.id);
  if (id === null) return null;
  const files = arr(j.artifacts).map(artifactOf);
  return {
    id,
    name: str(j.name),
    stage: str(j.stage),
    status: str(j.status),
    allowFailure: flag(j.allow_failure),
    createdAt: textOrNull(j.created_at),
    startedAt: textOrNull(j.started_at),
    finishedAt: textOrNull(j.finished_at),
    duration: num(j.duration),
    queuedDuration: num(j.queued_duration),
    coverage: num(j.coverage),
    webUrl: textOrNull(j.web_url),
    failureReason: textOrNull(j.failure_reason),
    tags: arr(j.tag_list).filter((t): t is string => typeof t === 'string'),
    runner: runnerOf(j.runner),
    user: personOf(j.user),
    artifacts: files.filter(f => f.fileType !== 'trace'),
    hasArchive: files.some(f => f.fileType === 'archive') || Object.keys(rec(j.artifacts_file)).length > 0,
    artifactsExpireAt: textOrNull(j.artifacts_expire_at),
    erasedAt: textOrNull(j.erased_at),
    pipelineId: num(rec(j.pipeline).id),
    ref: str(j.ref),
    downstream: null,
  };
}

/** The commit a job ran for, as its page's head says it. */
export interface JobCommit {
  shortId: string;
  title: string;
  author: string;
  webUrl: string | null;
}

function commitOf(raw: unknown): JobCommit | null {
  const c = rec(raw);
  const shortId = str(c.short_id);
  return shortId ? { shortId, title: str(c.title), author: str(c.author_name), webUrl: textOrNull(c.web_url) } : null;
}

/** One job: { ok, job, commit, pipeline } or { error, code }. */
export async function jobDetail(dir: string, opts: unknown = {}): Promise<{ ok: true; job: JobRow; commit: JobCommit | null; pipeline: { id: number; ref: string; sha: string; status: string } | null } | Failed> {
  const { remote, jobId } = rec(opts);
  if (!isId(jobId)) return { error: 'Not a job', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, textOrNull(remote));
  if (failure) return failure;
  const answer = await restGet(target, projectEndpoint(target, `/jobs/${jobId}`));
  if (!answer.ok) return answer;
  const job = normalizeJob(answer.json);
  if (!job) return { error: 'GitLab answered with something the app cannot read.', code: 'glab-failed' };
  const p = rec(rec(answer.json).pipeline);
  const pipeline = num(p.id) === null ? null : { id: num(p.id) as number, ref: str(p.ref), sha: str(p.sha), status: str(p.status) };
  return { ok: true, job, commit: commitOf(rec(answer.json).commit), pipeline };
}

/** The end of a log kept to `max` bytes, cut at a line: { text, truncated }. */
export function keepEnd(data: Buffer, max: number = LOG_KEEP_BYTES): { text: string; truncated: boolean } {
  if (data.length <= max) return { text: data.toString('utf8'), truncated: false };
  const tail = data.subarray(data.length - max).toString('utf8');
  const cut = tail.indexOf('\n');
  return { text: cut >= 0 ? tail.slice(cut + 1) : tail, truncated: true };
}

const NO_LOG = 'GitLab has no log for this job: it has not started yet, or its log was erased.';

/** A job's log as GitLab gives it, whole: the bytes, or why not. */
export async function trace(dir: string, opts: unknown = {}): Promise<{ ok: true; data: Buffer } | Failed> {
  const { remote, jobId } = rec(opts);
  if (!isId(jobId)) return { error: 'Not a job', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, textOrNull(remote));
  if (failure) return failure;
  const answer = await getBytes(target, projectEndpoint(target, `/jobs/${jobId}/trace`), LOG_TIMEOUT_MS);
  return !answer.ok && answer.code === 'not-found' ? { error: NO_LOG, code: 'not-found' } : answer;
}

// A runner of GitLab 18 and later writes each line of the log after a timestamp and a mark: "2026-12-19T11:13:17.104385Z 00O text"
// (O for the output, E for the error stream; a "+" in place of the space after it says the line goes on). GitLab's own page hides them.
const STAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]{8,32}Z [0-9a-f]{2}[OE][+ ]/gm;

/** A log without the timestamp and the mark in front of each line. */
export function withoutStamps(text: string): string {
  return text.replace(STAMP, '');
}

/** A job's log as GitLab keeps it (colour codes and sections in it): { ok, text, truncated } or { error, code }. */
export async function jobLog(dir: string, opts: unknown = {}): Promise<{ ok: true; text: string; truncated: boolean } | Failed> {
  const answer = await trace(dir, opts);
  if (!answer.ok) return answer;
  const kept = keepEnd(answer.data);
  return { ok: true, text: withoutStamps(kept.text), truncated: kept.truncated };
}
