// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-detail.ts — one pipeline as its page shows it: the pipeline, its jobs in their stages (a bridge job
// carries the downstream pipeline it started), the summary of its test report and the variables it ran with.
// What a tier or a role does not give (a test report, the variables of a pipeline) is left out, never an error.
// The value of a variable is sent only when the project's own variable list says it is neither masked nor
// protected; when that list cannot be read, no value is sent.

import { graphql, projectEndpoint, restGet } from './api';
import { normalizeJob } from './pipeline-job';
import type { Downstream, JobRow } from './pipeline-job';
import { normalizePipeline } from './pipelines';
import type { PipelineRow } from './pipelines';
import { arr, flag, isId, num, queryOf, readPages, rec, str, textOrNull } from './pipelines-common';
import type { Failed } from './pipelines-common';
import { targetFor } from './pipelines-target';
import type { Target } from './api';

export interface Stage {
  name: string;
  status: string;
  jobs: JobRow[];
}

export interface TestSummary {
  total: number;
  success: number;
  failed: number;
  skipped: number;
  error: number;
  /** Seconds the tests took. */
  time: number | null;
}

export interface PipelineVariable {
  key: string;
  type: string;
  /** Null when the value is not sent. */
  value: string | null;
}

export interface PipelineDetail {
  ok: true;
  pipeline: PipelineRow;
  stages: Stage[];
  summary: TestSummary | null;
  variables: PipelineVariable[] | null;
}

const MAX_PAGES = 5;
// The worst state first: what speaks for a stage of several jobs.
const STAGE_ORDER = ['failed', 'canceling', 'running', 'preparing', 'pending', 'waiting_for_resource', 'created', 'scheduled', 'manual', 'canceled', 'success', 'skipped'];

/** The state that speaks for a stage: a job that failed but is allowed to counts as a success. */
export function stageStatus(jobs: JobRow[]): string {
  const states = jobs.map((job) => (job.status === 'failed' && job.allowFailure ? 'success' : job.status));
  const first = states[0] ?? 'created';
  return STAGE_ORDER.find((state) => states.includes(state)) ?? first;
}

/**
 * The jobs in the stages of the pipeline. `order` is the order of the stages as the pipeline has them; without it the
 * stages follow the order their jobs were made in, which is the order they run in for most pipelines.
 */
function groupStages(jobs: JobRow[], order: readonly string[] = []): Stage[] {
  const stages = new Map<string, JobRow[]>();
  for (const job of [...jobs].sort((a, b) => a.id - b.id)) {
    const list = stages.get(job.stage) ?? [];
    list.push(job);
    stages.set(job.stage, list);
  }
  const rank = (name: string): number => {
    const at = order.indexOf(name);
    return at < 0 ? order.length : at;
  };
  return [...stages].sort(([a], [b]) => rank(a) - rank(b)).map(([name, list]) => ({ name, status: stageStatus(list), jobs: list }));
}

const STAGES_QUERY = `query($path: ID!, $iid: ID!) { project(fullPath: $path) { pipeline(iid: $iid) { stages { nodes { name } } } } }`;

interface StagesAnswer {
  project?: { pipeline?: { stages?: { nodes?: { name?: unknown }[] } | null } | null } | null;
}

/** The names of the stages in the order the pipeline has them, or none when GitLab will not say. */
async function readStageOrder(target: Target, iid: number | null): Promise<string[]> {
  if (iid === null) return [];
  const answer = await graphql<StagesAnswer>(target.host, STAGES_QUERY, { path: target.path, iid: String(iid) });
  if (!answer.ok) return [];
  return (answer.data.project?.pipeline?.stages?.nodes ?? []).map((node) => str(node.name)).filter(Boolean);
}

function downstreamOf(raw: unknown): Downstream | null {
  const d = rec(raw);
  const id = num(d.id);
  return id === null ? null : { id, projectId: num(d.project_id), status: str(d.status), ref: str(d.ref), sha: str(d.sha), webUrl: textOrNull(d.web_url) };
}

/** A bridge job: the card of the job that starts another pipeline, with that pipeline. */
function bridgeOf(raw: unknown): JobRow | null {
  const job = normalizeJob(raw);
  return job ? { ...job, downstream: downstreamOf(rec(raw).downstream_pipeline) } : null;
}

async function readJobs(target: Target, id: number, kind: 'jobs' | 'bridges'): Promise<JobRow[] | Failed> {
  const read = await readPages(target.host, projectEndpoint(target, `/pipelines/${id}/${kind}?${queryOf({ per_page: 100 })}`), MAX_PAGES);
  if (!('items' in read)) return read;
  const make = kind === 'jobs' ? normalizeJob : bridgeOf;
  return read.items.map(make).filter((job): job is JobRow => job !== null);
}

function summaryOf(json: unknown): TestSummary | null {
  const total = rec(rec(json).total);
  const count = num(total.count);
  if (!count) return null;
  return { total: count, success: num(total.success) ?? 0, failed: num(total.failed) ?? 0, skipped: num(total.skipped) ?? 0, error: num(total.error) ?? 0, time: num(total.time) };
}

async function readSummary(target: Target, id: number): Promise<TestSummary | null> {
  const answer = await restGet(target, projectEndpoint(target, `/pipelines/${id}/test_report_summary`));
  return answer.ok ? summaryOf(answer.json) : null;
}

/** The keys of the project's variables that hide their value: masked or protected ones. Null when the list cannot be read. */
async function hiddenKeys(target: Target): Promise<Set<string> | null> {
  const read = await readPages(target.host, projectEndpoint(target, `/variables?${queryOf({ per_page: 100 })}`), MAX_PAGES);
  if (!('items' in read)) return null;
  const keys = read.items
    .map(rec)
    .filter((v) => flag(v.masked) || flag(v.protected))
    .map((v) => str(v.key));
  return new Set(keys);
}

async function readVariables(target: Target, id: number): Promise<PipelineVariable[] | null> {
  const answer = await restGet(target, projectEndpoint(target, `/pipelines/${id}/variables`));
  if (!answer.ok) return null;
  const hidden = await hiddenKeys(target);
  return arr(answer.json)
    .map(rec)
    .map((v) => ({
      key: str(v.key),
      type: str(v.variable_type) || 'env_var',
      value: hidden && !hidden.has(str(v.key)) ? str(v.value) : null,
    }));
}

/** The pipeline `pipelineId`: { ok, pipeline, stages, summary, variables } or { error, code }. */
export async function detail(dir: string, opts: unknown = {}): Promise<PipelineDetail | Failed> {
  const { remote, pipelineId } = rec(opts);
  if (!isId(pipelineId)) return { error: 'Not a pipeline', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, textOrNull(remote));
  if (failure) return failure;
  const answer = await restGet(target, projectEndpoint(target, `/pipelines/${pipelineId}`));
  if (!answer.ok) return answer;
  const pipeline = normalizePipeline(answer.json);
  if (!pipeline) return { error: 'GitLab answered with something the app cannot read.', code: 'glab-failed' };
  const [jobs, bridges, summary, variables, order] = await Promise.all([readJobs(target, pipelineId, 'jobs'), readJobs(target, pipelineId, 'bridges'), readSummary(target, pipelineId), readVariables(target, pipelineId), readStageOrder(target, pipeline.iid)]);
  if (!Array.isArray(jobs)) return jobs;
  return { ok: true, pipeline, stages: groupStages([...jobs, ...(Array.isArray(bridges) ? bridges : [])], order), summary, variables };
}
