// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-manage.ts — the lists of the Pipelines view's Manage pages: the project's pipeline schedules (each with
// its last pipeline), the runners that can take its jobs, its environments and their deployments. Each is a page
// of GitLab's own list; a role that may not read one (runners need a maintainer) gets GitLab's refusal in words.

import { projectEndpoint, restGet } from './api';
import { arr, flag, mapLimit, num, pageOf, personOf, queryOf, rec, str, textOrNull } from './pipelines-common';
import type { Failed, Person } from './pipelines-common';
import { targetFor } from './pipelines-target';
import type { Target } from './api';

export type Section = 'schedules' | 'runners' | 'environments' | 'deployments';

export interface Schedule {
  id: number;
  description: string;
  ref: string;
  cron: string;
  timezone: string;
  nextRunAt: string | null;
  active: boolean;
  owner: Person | null;
  lastPipeline: { id: number; status: string; webUrl: string | null } | null;
}

export interface Runner {
  id: number;
  description: string;
  shared: boolean;
  type: string;
  paused: boolean;
  online: boolean;
  status: string;
}

export interface Environment {
  id: number;
  name: string;
  externalUrl: string | null;
  state: string;
  tier: string | null;
  lastDeployment: Deployment | null;
}

export interface Deployment {
  id: number;
  iid: number | null;
  status: string;
  ref: string;
  sha: string;
  environment: string;
  createdAt: string | null;
  updatedAt: string | null;
  user: Person | null;
  jobId: number | null;
  jobName: string | null;
  pipelineId: number | null;
}

export type ManageItem = Schedule | Runner | Environment | Deployment;

const PER_PAGE = 30;
const SCHEDULE_DETAILS_AT_ONCE = 4;
const ENV_STATES = new Set(['available', 'stopped']);
const ENV_NAME = /^[\w ./-]{1,255}$/;

function pipelineOf(raw: unknown): Schedule['lastPipeline'] {
  const p = rec(raw);
  const id = num(p.id);
  return id === null ? null : { id, status: str(p.status), webUrl: textOrNull(p.web_url) };
}

function normalizeSchedule(raw: unknown): Schedule | null {
  const s = rec(raw);
  const id = num(s.id);
  if (id === null) return null;
  return {
    id,
    description: str(s.description),
    ref: str(s.ref),
    cron: str(s.cron),
    timezone: str(s.cron_timezone) || 'UTC',
    nextRunAt: textOrNull(s.next_run_at),
    active: flag(s.active),
    owner: personOf(s.owner),
    lastPipeline: pipelineOf(s.last_pipeline),
  };
}

function normalizeRunner(raw: unknown): Runner | null {
  const r = rec(raw);
  const id = num(r.id);
  if (id === null) return null;
  return {
    id,
    description: str(r.description) || str(r.name),
    shared: flag(r.is_shared),
    type: str(r.runner_type),
    paused: r.active === false || flag(r.paused),
    online: flag(r.online),
    status: str(r.status),
  };
}

function normalizeDeployment(raw: unknown): Deployment | null {
  const d = rec(raw);
  const id = num(d.id);
  if (id === null) return null;
  const job = rec(d.deployable);
  return {
    id,
    iid: num(d.iid),
    status: str(d.status),
    ref: str(d.ref),
    sha: str(d.sha),
    environment: str(rec(d.environment).name),
    createdAt: textOrNull(d.created_at),
    updatedAt: textOrNull(d.updated_at),
    user: personOf(d.user),
    jobId: num(job.id),
    jobName: textOrNull(job.name),
    pipelineId: num(rec(job.pipeline).id),
  };
}

function normalizeEnvironment(raw: unknown): Environment | null {
  const e = rec(raw);
  const id = num(e.id);
  if (id === null) return null;
  return {
    id,
    name: str(e.name),
    externalUrl: textOrNull(e.external_url),
    state: str(e.state),
    tier: textOrNull(e.tier),
    lastDeployment: e.last_deployment ? normalizeDeployment(e.last_deployment) : null,
  };
}

/** Each schedule of the page with its last pipeline, which the list does not give. */
async function withLastPipelines(target: Target, schedules: Schedule[]): Promise<Schedule[]> {
  return mapLimit(schedules, SCHEDULE_DETAILS_AT_ONCE, async (schedule) => {
    const answer = await restGet(target, projectEndpoint(target, `/pipeline_schedules/${schedule.id}`));
    return answer.ok ? { ...schedule, lastPipeline: pipelineOf(rec(answer.json).last_pipeline) ?? schedule.lastPipeline } : schedule;
  });
}

interface Filters {
  page: number;
  state: string;
  environment: string;
}

const ENDPOINTS: Record<Section, (f: Filters) => string> = {
  schedules: (f) => `/pipeline_schedules?${queryOf({ per_page: PER_PAGE, page: f.page })}`,
  runners: (f) => `/runners?${queryOf({ per_page: PER_PAGE, page: f.page })}`,
  environments: (f) => `/environments?${queryOf({ per_page: PER_PAGE, page: f.page, states: f.state })}`,
  deployments: (f) => `/deployments?${queryOf({ per_page: PER_PAGE, page: f.page, order_by: 'created_at', sort: 'desc', environment: f.environment })}`,
};

/** The filters of a page the caller sent, each checked; one that is not valid is left out. */
function filtersOf(o: Record<string, unknown>): Filters {
  return {
    page: pageOf(o.page),
    state: typeof o.state === 'string' && ENV_STATES.has(o.state) ? o.state : '',
    environment: typeof o.environment === 'string' && ENV_NAME.test(o.environment) && !o.environment.includes('..') ? o.environment : '',
  };
}

const NORMALIZERS: Record<Section, (raw: unknown) => ManageItem | null> = {
  schedules: normalizeSchedule,
  runners: normalizeRunner,
  environments: normalizeEnvironment,
  deployments: normalizeDeployment,
};

const isSection = (value: unknown): value is Section => typeof value === 'string' && Object.hasOwn(NORMALIZERS, value);

const isSchedule = (item: ManageItem): item is Schedule => 'cron' in item;

/** A page of a Manage list: { ok, section, items, page, nextPage } or { error, code }. */
export async function manage(dir: string, opts: unknown = {}): Promise<{ ok: true; section: Section; items: ManageItem[]; page: number; nextPage: number | null } | Failed> {
  const o = rec(opts);
  if (!isSection(o.section)) return { error: 'Not a list of the Pipelines view', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, textOrNull(o.remote));
  if (failure) return failure;
  const answer = await restGet(target, projectEndpoint(target, ENDPOINTS[o.section](filtersOf(o))));
  if (!answer.ok) return answer;
  const found = arr(answer.json)
    .map(NORMALIZERS[o.section])
    .filter((item): item is ManageItem => item !== null);
  const items = o.section === 'schedules' ? await withLastPipelines(target, found.filter(isSchedule)) : found;
  return { ok: true, section: o.section, items, page: pageOf(o.page), nextPage: answer.nextPage };
}
