// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Workflow files: what the view needs of one, and one of a commit or a branch read from GitHub.

import * as yaml from 'js-yaml';
import * as AM from '../../shared/src/actions-model';
import { isSha, textOf } from './actions-checks';
import { repoPath, restGet, reword } from './actions-rest';
import { files, remember } from './actions-state';
import type { Failed, ParsedWorkflow, Target, WorkflowJobDef } from './actions-types';
import { fieldOf, fieldsIn, isList, isObject } from '../common/unknown-values';

const MAX_FILE_BYTES = 1024 * 1024;

const isJobDef = (value: unknown): value is WorkflowJobDef => isObject(value);
function needsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return isList(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const isScalar = (value: unknown): value is string | number | boolean | bigint => ['string', 'number', 'boolean', 'bigint'].includes(typeof value);

/** A value of YAML as text; '' for none, a list or a map. */
function scalar(value: unknown): string {
  return isScalar(value) ? String(value) : '';
}

function readYaml(text: unknown): { doc: unknown; error?: undefined } | { error: string } {
  try {
    return { doc: yaml.load(textOf(text), { json: true }) };
  } catch (err) {
    const reason: unknown = fieldOf(err, 'reason') || fieldOf(err, 'message') || err;
    return { error: `The workflow file is not valid YAML: ${String(reason).split('\n')[0]}` };
  }
}

/** The events `on` names, and what each of them is given. */
function triggersOf(on: unknown): { events: string[]; triggers: Record<string, unknown> } {
  if (typeof on === 'string') return { events: [on], triggers: {} };
  if (isList(on)) return { events: on.filter((e): e is string => typeof e === 'string'), triggers: {} };
  if (isObject(on)) return { events: Object.keys(on), triggers: on };
  return { events: [], triggers: {} };
}

function scheduleOf(schedule: unknown): ParsedWorkflow['schedule'] {
  if (!isList(schedule)) return [];
  return schedule.filter((s): s is { cron: string; timezone?: unknown } => isObject(s) && typeof s.cron === 'string').map((s) => ({ cron: s.cron, timezone: scalar(s.timezone) }));
}

function jobOf(key: string, value: unknown): ParsedWorkflow['jobs'][number] {
  const def: WorkflowJobDef = isJobDef(value) ? value : {};
  return {
    key,
    name: scalar(def.name) || key,
    needs: needsOf(def.needs),
    matrix: isObject(def.strategy) && !!def.strategy.matrix,
    uses: typeof def.uses === 'string' ? def.uses : null,
    environment: typeof def.environment === 'string' ? def.environment : scalar(def.environment && def.environment.name),
  };
}

function jobsOf(jobs: unknown): ParsedWorkflow['jobs'] {
  const jobsDoc: Record<string, unknown> = isObject(jobs) && !isList(jobs) ? jobs : {};
  return Object.keys(jobsDoc).map((key) => jobOf(key, jobsDoc[key]));
}

/**
 * What the view needs of a workflow file: its name, the events it runs on,
 * the "Run workflow" fields (null without workflow_dispatch), its schedule and
 * its jobs with their needs. A file YAML cannot read gives { error }.
 */
export function parseWorkflow(text: unknown): ParsedWorkflow | { error: string } {
  const read = readYaml(text);
  if (read.error !== undefined) return { error: read.error };
  const { doc } = read;
  if (!isObject(doc) || isList(doc)) return { error: 'The workflow file has no workflow in it.' };
  const { events, triggers } = triggersOf(doc.on === undefined ? doc.true : doc.on); // YAML 1.1 readers turn `on` into true
  const dispatch = events.includes('workflow_dispatch') ? AM.dispatchFields(triggers.workflow_dispatch && fieldsIn(triggers.workflow_dispatch).inputs) : null;
  return { name: scalar(doc.name), runName: scalar(doc['run-name']), events, dispatch, schedule: scheduleOf(triggers.schedule), jobs: jobsOf(doc.jobs) };
}

/** A workflow file at a commit (kept: it cannot change) or a branch (with its ETag), parsed. */
export async function workflowFileAt(target: Target, filePath: string, ref: string): Promise<{ ok: true; text: string; parsed: ParsedWorkflow; error?: undefined; code?: undefined } | (Failed & { text?: string })> {
  const key = `${target.host}/${target.owner}/${target.repo}/${filePath}@${ref}`;
  const kept = isSha(ref) ? files.get(key) : undefined;
  if (kept) return { ok: true, ...kept };
  const answer = await restGet(target, `${repoPath(target)}/contents/${filePath}?ref=${encodeURIComponent(ref)}`, { accept: 'application/vnd.github.raw' });
  if (!answer.ok) return reword(answer, `There is no ${filePath} at ${isSha(ref) ? AM.shortSha(ref) : ref}.`);
  if (Buffer.byteLength(answer.body) > MAX_FILE_BYTES) return { error: 'The workflow file is larger than the app reads.', code: 'gh-failed' };
  const parsed = parseWorkflow(answer.body);
  if ('error' in parsed) return { error: parsed.error, code: 'bad-workflow', text: answer.body };
  const entry = { text: answer.body, parsed };
  if (isSha(ref)) remember(files, key, entry, 100);
  return { ok: true, ...entry };
}
