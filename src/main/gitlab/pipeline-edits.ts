// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-edits.ts — what the Pipelines view changes on GitLab, as the buttons of GitLab's own pages do: run a
// pipeline on a ref with variables, retry or cancel a pipeline or a job, play a manual job, erase a job or its
// artifacts, delete a pipeline, make, change, run, take over or delete a pipeline schedule, stop an environment.
//
// Each change is one `kind` from KINDS, which names its fields, the check of each field, the REST method and
// path, and the body. The path holds only checked ids; every text travels as the JSON body on glab's stdin.

import { checkChangeParams } from '../pull-request-edits';
import { projectEndpoint, rest } from './api';
import { isId, isRef, num, rec, textOrNull } from './pipelines-common';
import type { Failed, Rec } from './pipelines-common';
import { targetFor } from './pipelines-target';
import type { Method } from './api';
import { isList } from '../../common/unknown-values';

type Check = (value: unknown) => boolean;

/** The fields of a change, once checkChangeParams has accepted them. */
interface Fields {
  ref: string;
  variables?: { key: string; value: string; variableType?: string }[];
  pipelineId: number;
  jobId: number;
  scheduleId: number;
  environmentId: number;
  description: string;
  cron: string;
  timezone?: string;
  active?: boolean;
  force?: boolean;
}

/** One kind of change (see KINDS). */
interface Kind {
  fields: Record<string, Check>;
  optional?: string[];
  check?: (p: Fields) => string | null;
  method: Method;
  path: (p: Fields) => string;
  body?: (p: Fields) => unknown;
  done: (p: Fields) => string;
}

export interface Edited {
  ok: true;
  kind: unknown;
  message: string;
  pipelineId?: number;
  jobId?: number;
  url?: string | null;
}

const MAX_VARIABLES = 50;
const MAX_VALUE = 65_535;
const KEY = /^[A-Za-z_]\w{0,254}$/;
const CRON = /^[\w*/,?#@ -]{5,100}$/;
const TIMEZONE = /^[A-Za-z][\w+/ -]{0,63}$/;

const isBool: Check = (v) => typeof v === 'boolean';
const isDescription: Check = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 255;
const isCron: Check = (v) => typeof v === 'string' && CRON.test(v) && v.trim().split(/\s+/).length >= 5;
const isTimezone: Check = (v) => typeof v === 'string' && TIMEZONE.test(v);

/** The variables of a run: at most 50, each a name GitLab takes with a text, a name once. */
const isVariables: Check = (v) => {
  if (!isList(v) || v.length > MAX_VARIABLES) return false;
  const items = v.map(rec);
  const keys = items.map((item) => item.key);
  return items.every((item) => typeof item.key === 'string' && KEY.test(item.key) && typeof item.value === 'string' && item.value.length <= MAX_VALUE && (item.variableType === undefined || item.variableType === 'env_var' || item.variableType === 'file')) && new Set(keys).size === keys.length;
};

const pipelines = (p: Fields): string => `/pipelines/${p.pipelineId}`;
const jobs = (p: Fields): string => `/jobs/${p.jobId}`;
const schedules = (p: Fields): string => `/pipeline_schedules/${p.scheduleId}`;

const SCHEDULE_FIELDS = { description: isDescription, ref: isRef, cron: isCron, timezone: isTimezone, active: isBool };

/** What a schedule's change sends: the fields that are there. */
function scheduleBody(p: Partial<Fields>): Rec {
  const body: Rec = {};
  if (p.description !== undefined) body.description = p.description;
  if (p.ref !== undefined) body.ref = p.ref;
  if (p.cron !== undefined) body.cron = p.cron;
  if (p.timezone !== undefined) body.cron_timezone = p.timezone;
  if (p.active !== undefined) body.active = p.active;
  return body;
}

/**
 * Each kind: `fields` (name → check), `optional` field names, the REST `method`, the `path` from the fields,
 * the JSON `body` when it has one, and `done`, the sentence shown afterwards.
 */
const KINDS: Record<string, Kind> = {
  run: {
    fields: { ref: isRef, variables: isVariables },
    optional: ['variables'],
    method: 'POST',
    path: () => '/pipeline',
    body: (p) => ({ ref: p.ref, variables: (p.variables ?? []).map((v) => ({ key: v.key, value: v.value, variable_type: v.variableType ?? 'env_var' })) }),
    done: (p) => `A pipeline is running on ${p.ref}.`,
  },
  'retry-pipeline': { fields: { pipelineId: isId }, method: 'POST', path: (p) => `${pipelines(p)}/retry`, done: () => 'Retrying the failed jobs of the pipeline.' },
  'cancel-pipeline': { fields: { pipelineId: isId }, method: 'POST', path: (p) => `${pipelines(p)}/cancel`, done: () => 'Cancelling the pipeline.' },
  'delete-pipeline': { fields: { pipelineId: isId }, method: 'DELETE', path: pipelines, done: () => 'The pipeline is deleted.' },
  'retry-job': { fields: { jobId: isId }, method: 'POST', path: (p) => `${jobs(p)}/retry`, done: () => 'Running the job again.' },
  'cancel-job': { fields: { jobId: isId }, method: 'POST', path: (p) => `${jobs(p)}/cancel`, done: () => 'Cancelling the job.' },
  'play-job': {
    fields: { jobId: isId, variables: isVariables },
    optional: ['variables'],
    method: 'POST',
    path: (p) => `${jobs(p)}/play`,
    body: (p) => (p.variables?.length ? { job_variables_attributes: p.variables.map((v) => ({ key: v.key, value: v.value })) } : null),
    done: () => 'Running the job.',
  },
  'erase-job': { fields: { jobId: isId }, method: 'POST', path: (p) => `${jobs(p)}/erase`, done: () => "The job's log and artifacts are erased." },
  'delete-artifacts': { fields: { jobId: isId }, method: 'DELETE', path: (p) => `${jobs(p)}/artifacts`, done: () => "The job's artifacts are deleted." },
  'schedule-create': {
    fields: SCHEDULE_FIELDS,
    optional: ['timezone', 'active'],
    method: 'POST',
    path: () => '/pipeline_schedules',
    body: scheduleBody,
    done: () => 'The schedule is made.',
  },
  'schedule-edit': {
    fields: { scheduleId: isId, ...SCHEDULE_FIELDS },
    optional: Object.keys(SCHEDULE_FIELDS),
    check: (p) => (Object.keys(scheduleBody(p)).length ? null : 'Nothing to change in the schedule'),
    method: 'PUT',
    path: schedules,
    body: scheduleBody,
    done: () => 'The schedule is saved.',
  },
  'schedule-take-ownership': { fields: { scheduleId: isId }, method: 'POST', path: (p) => `${schedules(p)}/take_ownership`, done: () => 'The schedule is yours now.' },
  'schedule-run': { fields: { scheduleId: isId }, method: 'POST', path: (p) => `${schedules(p)}/play`, done: () => 'The schedule runs now.' },
  'schedule-delete': { fields: { scheduleId: isId }, method: 'DELETE', path: schedules, done: () => 'The schedule is deleted.' },
  'environment-stop': {
    fields: { environmentId: isId, force: isBool },
    optional: ['force'],
    method: 'POST',
    path: (p) => `/environments/${p.environmentId}/stop`,
    body: (p) => (p.force ? { force: true } : null),
    done: () => 'Stopping the environment.',
  },
};

/** The fields of a change once checked, or { error }: only the kind's own fields (and `remote`, `kind`). */
export function checkParams(params: unknown): { error: string } | { spec: Kind; fields: Fields } {
  return checkChangeParams<Kind, Fields>(KINDS, params, 'Unknown Pipelines change');
}

/** GitLab's refusals in plainer words; the rest as GitLab words them. */
function editFailure(failure: Failed): Failed {
  if (failure.code === 'not-found') return { ...failure, error: 'GitLab no longer has it, or your account cannot change it. Refresh to see it as it is now.' };
  if (/unplayable|not retryable|cannot be retried|not cancelable|already finished/i.test(failure.error)) {
    return { error: 'The state of it changed meanwhile, so that cannot be done now. Refresh to see it as it is now.', code: 'conflict' };
  }
  return failure;
}

/** What the answer of GitLab adds to the result: the pipeline or the job it made, and where to see it. */
function resultOf(kind: string, json: unknown): Pick<Edited, 'pipelineId' | 'jobId' | 'url'> {
  const made = rec(json);
  const id = num(made.id);
  if (id === null) return {};
  if (kind === 'run') return { pipelineId: id, url: textOrNull(made.web_url) };
  return kind === 'retry-job' ? { jobId: id, url: textOrNull(made.web_url) } : {};
}

/** One change to the project's pipelines: { ok, kind, message, … } or { error, code }. */
export async function edit(dir: string, params: unknown = {}): Promise<Edited | Failed> {
  const checked = checkParams(params);
  if ('error' in checked) return { error: checked.error, code: 'bad-request' };
  const { spec, fields } = checked;
  const { target, failure } = await targetFor(dir, textOrNull(rec(params).remote));
  if (failure) return failure;
  const body = spec.body ? spec.body(fields) : null;
  const answer = await rest(target, spec.method, projectEndpoint(target, spec.path(fields)), body ? { body } : {});
  if (!answer.ok) return editFailure(answer);
  const kind = String(rec(params).kind);
  return { ok: true, kind, message: spec.done(fields), ...resultOf(kind, answer.json) };
}
