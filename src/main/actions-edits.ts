// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actions-edits.js — what the Actions view changes on GitHub, as the buttons of
// GitHub's Actions tab do: run a workflow by hand ("Run workflow"), re-run a
// run, its failed jobs or one job (with debug logging), cancel or force-cancel
// a run, delete a run or its logs, enable and disable a workflow, approve a
// fork's run, approve or reject the deployments a run waits for, delete an
// artifact or a cache, remove a self-hosted runner or set its labels; and the
// two downloads, an artifact and a log.
//
// Each change is one `kind` from KINDS, which names its fields, the check of
// each field, the REST method and path, and the body. The path holds only
// validated ids and file names; every text (inputs, comments, labels) travels
// as the JSON body on gh's stdin.

import fs from 'fs';
import path from 'path';
import * as AM from '../../shared/src/actions-model';
import * as pr from './pull-requests';
import * as actions from './actions';
import { hasControl, textOf } from './actions-checks';
import { checkChangeParams } from './pull-request-edits';
import type { GhResult } from './pull-requests';
import { isList, isObject, isWhole } from '../common/unknown-values';

/** An error result: `error` in words the view shows, `code` for the caller. */
interface Failure {
  ok?: false;
  error: string;
  code?: string;
  resetAt?: number | null;
  pending?: boolean;
}

/** A check of one field's value. */
type Check = (v: unknown) => boolean;

/**
 * The fields of a change, once checkParams has accepted them: every field of
 * the kind but the optional ones is there and has passed its check.
 */
type Fields = {
  workflowId: number | string;
  ref: string;
  inputs?: Record<string, string>;
  runId: number;
  failedOnly?: boolean;
  debug?: boolean;
  jobId: number;
  environmentIds: number[];
  state: string;
  comment?: string;
  artifactId: number;
  cacheId?: number;
  key?: string;
  runnerId: number;
  labels: string[];
};

/** One kind of change (see KINDS). */
interface Kind {
  fields: Record<string, Check>;
  optional?: string[];
  check?: (p: Fields) => string | null;
  method: string;
  path: (p: Fields, repo: string) => string;
  body?: (p: Fields) => unknown;
  done: (p: Fields) => string;
}

const MAX_COMMENT = 65536;
const MAX_LIST = 100;
const MAX_INPUTS_SIZE = 65535;

// --- Checks of the fields ---

const isId = (v: unknown): v is number => isWhole(v) && Number.isSafeInteger(v) && v > 0;
const isBool: Check = (v) => typeof v === 'boolean';
const isWorkflow: Check = (v) => isId(v) || (typeof v === 'string' && /^[A-Za-z0-9._-]{1,200}\.ya?ml$/.test(v));
const isRef: Check = (v) => typeof v === 'string' && !/^[0-9a-f]{40}$/.test(v) && actions.isRef(v);
const isComment: Check = (v) => typeof v === 'string' && v.length <= MAX_COMMENT;
const listOf =
  (check: Check): Check =>
  (v) =>
    isList(v) && v.length > 0 && v.length <= MAX_LIST && v.every(check);
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    values.some((value) => value === v);
// A runner's custom label: what GitHub takes (letters, digits, - _ . : and no spaces).
const isLabel: Check = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/.test(v);
const isCacheKey: Check = (v) => typeof v === 'string' && v.length > 0 && v.length <= 512 && !hasControl(v, 0x1f);
const isCacheRef: Check = (v) => typeof v === 'string' && /^refs\/(heads|tags|pull)\/\S{1,250}$/.test(v) && !hasControl(v, 0x20);

/** The "Run workflow" inputs: at most 25 names GitHub takes, each value a string, 65,535 characters together. */
export function isInputs(v: unknown): boolean {
  if (!isObject(v) || isList(v)) return false;
  const inputs = v;
  const keys = Object.keys(inputs);
  if (keys.length > AM.MAX_INPUTS) return false;
  if (!keys.every((k) => /^[A-Za-z_][A-Za-z0-9_-]{0,99}$/.test(k) && typeof inputs[k] === 'string')) return false;
  return JSON.stringify(inputs).length <= MAX_INPUTS_SIZE;
}

const runs = (p: Fields, repo: string): string => `repos/${repo}/actions/runs/${p.runId}`;

/** What a review of the deployments a run waits for says it did. */
function reviewedText({ state, environmentIds }: Fields): string {
  if (state !== 'approved') return 'Rejected: the run will not deploy.';
  const count = environmentIds.length;
  const where = count === 1 ? 'the environment' : `${count} environments`;
  return `Approved: deploying to ${where}.`;
}

/** A cache is named by its id or by its key: why it is not, or null. */
function cacheNamed({ cacheId, key, ref }: Fields): string | null {
  if (!cacheId) return key ? null : 'A cache needs its id or its key';
  return key || ref ? 'A cache is deleted by its id or by its key, not both' : null;
}

/** One cache by its id, or every cache with a key, on one ref when one is named. */
function cachePath({ cacheId, key, ref }: Fields, repo: string): string {
  if (cacheId) return `repos/${repo}/actions/caches/${cacheId}`;
  const onRef = ref ? `&ref=${encodeURIComponent(ref)}` : '';
  return `repos/${repo}/actions/caches?key=${encodeURIComponent(String(key))}${onRef}`;
}

/**
 * Each kind: `fields` (name → check), `optional` field names, the REST
 * `method`, the `path` from the fields, the JSON `body` when it has one, and
 * `done`, the sentence shown afterwards.
 */
export const KINDS: Record<string, Kind> = {
  dispatch: {
    fields: { workflowId: isWorkflow, ref: isRef, inputs: isInputs },
    optional: ['inputs'],
    method: 'POST',
    path: (p, repo) => `repos/${repo}/actions/workflows/${encodeURIComponent(String(p.workflowId))}/dispatches`,
    body: (p) => ({ ref: p.ref, inputs: p.inputs || {}, return_run_details: true }),
    done: () => 'Workflow run was successfully requested.',
  },
  rerun: {
    // All the jobs, or (failedOnly) the failed ones and what depends on them.
    fields: { runId: isId, failedOnly: isBool, debug: isBool },
    optional: ['failedOnly', 'debug'],
    method: 'POST',
    path: (p, repo) => `${runs(p, repo)}/${p.failedOnly ? 'rerun-failed-jobs' : 'rerun'}`,
    body: (p) => (p.debug ? { enable_debug_logging: true } : null),
    done: (p) => (p.failedOnly ? 'Re-running the failed jobs.' : 'Re-running all jobs.'),
  },
  'rerun-job': {
    fields: { jobId: isId, debug: isBool },
    optional: ['debug'],
    method: 'POST',
    path: (p, repo) => `repos/${repo}/actions/jobs/${p.jobId}/rerun`,
    body: (p) => (p.debug ? { enable_debug_logging: true } : null),
    done: () => 'Re-running the job.',
  },
  cancel: {
    fields: { runId: isId },
    method: 'POST',
    path: (p, repo) => `${runs(p, repo)}/cancel`,
    done: () => 'Cancelling the workflow run.',
  },
  'force-cancel': {
    // Stops the run even past `always()` steps: for a run a cancel does not stop.
    fields: { runId: isId },
    method: 'POST',
    path: (p, repo) => `${runs(p, repo)}/force-cancel`,
    done: () => 'Force-cancelling the workflow run.',
  },
  'delete-run': {
    fields: { runId: isId },
    method: 'DELETE',
    path: runs,
    done: () => 'The workflow run is deleted.',
  },
  'delete-logs': {
    fields: { runId: isId },
    method: 'DELETE',
    path: (p, repo) => `${runs(p, repo)}/logs`,
    done: () => "The run's logs are deleted.",
  },
  enable: {
    fields: { workflowId: isWorkflow },
    method: 'PUT',
    path: (p, repo) => `repos/${repo}/actions/workflows/${encodeURIComponent(String(p.workflowId))}/enable`,
    done: () => 'Workflow enabled.',
  },
  disable: {
    fields: { workflowId: isWorkflow },
    method: 'PUT',
    path: (p, repo) => `repos/${repo}/actions/workflows/${encodeURIComponent(String(p.workflowId))}/disable`,
    done: () => 'Workflow disabled.',
  },
  'approve-fork': {
    // A first-time contributor's pull request from a fork waits for this.
    fields: { runId: isId },
    method: 'POST',
    path: (p, repo) => `${runs(p, repo)}/approve`,
    done: () => 'Approved: the workflows run now.',
  },
  'review-deployments': {
    fields: { runId: isId, environmentIds: listOf(isId), state: oneOf('approved', 'rejected'), comment: isComment },
    optional: ['comment'],
    method: 'POST',
    path: (p, repo) => `${runs(p, repo)}/pending_deployments`,
    body: (p) => ({ environment_ids: p.environmentIds, state: p.state, comment: p.comment || '' }),
    done: reviewedText,
  },
  'delete-artifact': {
    fields: { artifactId: isId },
    method: 'DELETE',
    path: (p, repo) => `repos/${repo}/actions/artifacts/${p.artifactId}`,
    done: () => 'Artifact deleted.',
  },
  'delete-cache': {
    // One cache by its id, or every cache with a key (on one ref).
    fields: { cacheId: isId, key: isCacheKey, ref: isCacheRef },
    optional: ['cacheId', 'key', 'ref'],
    check: cacheNamed,
    method: 'DELETE',
    path: cachePath,
    done: (p) => (p.cacheId ? 'Cache deleted.' : 'The caches with that key are deleted.'),
  },
  'runner-remove': {
    fields: { runnerId: isId },
    method: 'DELETE',
    path: (p, repo) => `repos/${repo}/actions/runners/${p.runnerId}`,
    done: () => 'Runner removed.',
  },
  'runner-labels': {
    // The runner's custom labels, all of them: GitHub replaces the set.
    fields: { runnerId: isId, labels: (v: unknown) => isList(v) && v.length <= MAX_LIST && v.every(isLabel) },
    method: 'PUT',
    path: (p, repo) => `repos/${repo}/actions/runners/${p.runnerId}/labels`,
    body: (p) => ({ labels: p.labels }),
    done: () => 'Labels saved.',
  },
};

/** The fields of a change once checked, or { error }: only the kind's own fields (and `remote`, `kind`). */
export function checkParams(params: unknown): { error: string } | { spec: Kind; fields: Fields } {
  return checkChangeParams<Kind, Fields>(KINDS, params, 'Unknown Actions change');
}

/** What GitHub says it does not have, by what was asked of it. */
function goneText(kind: unknown): string {
  if (kind === 'dispatch' || kind === 'enable' || kind === 'disable') return 'GitHub does not know this workflow any more, or your account cannot change it.';
  return 'GitHub no longer has it, or your account cannot change it. Refresh to see it as it is now.';
}

const isRefusal = (text: string): boolean => /Resource not accessible|Must have admin rights|HTTP 403/i.test(text) && !/rate limit/i.test(text);

/** `text` without the "(HTTP 403)" gh ends it with, and the spaces around that. */
function without403(text: string): string {
  const said = text.trimEnd();
  return said.endsWith('(HTTP 403)') ? said.slice(0, -'(HTTP 403)'.length).trimEnd() : text;
}

/** GitHub's refusals in plainer words, by kind; the rest as GitHub words them. */
export function editFailure(kind: unknown, failure: Failure): Failure {
  const text = textOf(failure.error);
  if (failure.code === 'not-found') return { ...failure, error: goneText(kind) };
  if (/HTTP 409|Cannot cancel a workflow run that is completed/i.test(text)) return { ...failure, error: 'The run has already finished.', code: 'conflict' };
  if (isRefusal(text)) return { ...failure, error: `Your account may not do this in this repository. (${without403(text) || 'GitHub said no'})`, code: 'forbidden' };
  return failure;
}

/** One REST write through gh, the body as JSON on stdin: { ok, json } or an error result. */
async function restWrite(target: pr.ParsedRemote, method: string, apiPath: string, body: unknown): Promise<Failure | { ok: true; json: Record<string, unknown> | null }> {
  const args = ['api', '--hostname', target.host, '--method', method, apiPath];
  if (body) args.push('--input', '-');
  let result: GhResult;
  try {
    result = await pr.run(args, { input: body ? JSON.stringify(body) : null, timeoutMs: pr.ACTION_TIMEOUT_MS });
  } catch (err) {
    return actions.reword(pr.thrownFailure(err));
  }
  if (result.code !== 0) return pr.ghFailure(result, target);
  return { ok: true, json: answered(result.stdout) };
}

/** What GitHub wrote back, null when it is nothing or no object. */
function answered(stdout: string): Record<string, unknown> | null {
  try {
    const read: unknown = stdout && stdout.trim() ? JSON.parse(stdout) : null;
    return isObject(read) ? read : null;
  } catch {
    return null; // What is not JSON is left out: the change was made all the same.
  }
}

// GitHub answers "Run workflow" with the new run's id a few seconds before the
// run itself can be read: until then, GET runs/{id} is a 404. The view opens
// the run straight away, so wait until it is there (the tests shorten this).
export const RUN_WAIT = { tries: 8, delayMs: 1500 };

/** False only when every try was a 404; any other answer stops waiting. */
async function runReadable(target: pr.ParsedRemote, repo: string, runId: number): Promise<boolean> {
  for (let i = 0; i < RUN_WAIT.tries; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, RUN_WAIT.delayMs));
    let result: GhResult;
    try {
      result = await pr.run(['api', '--hostname', target.host, `repos/${repo}/actions/runs/${runId}`, '--jq', '.id'], { timeoutMs: pr.ACTION_TIMEOUT_MS });
    } catch {
      return true;
    }
    if (result.code === 0 || !/HTTP 404/.test(textOf(result.stderr))) return true;
  }
  return false;
}

interface Changed {
  ok: true;
  kind: unknown;
  message: string;
  url?: string | null;
  runId?: number;
}

/**
 * "Run workflow" answers with the run it started (GitHub, since 2026-02): it goes with `changed`. A run GitHub still
 * cannot read is left out: the view shows the list instead.
 */
async function withStartedRun(changed: Changed, json: Record<string, unknown> | null, target: pr.ParsedRemote, repo: string): Promise<Changed> {
  const runId = json?.workflow_run_id;
  if (!json || !isWhole(runId) || !Number.isSafeInteger(runId)) return changed;
  changed.url = typeof json.html_url === 'string' ? json.html_url : null;
  if (await runReadable(target, repo, runId)) changed.runId = runId;
  return changed;
}

/** One change to GitHub Actions: { ok, kind, message, … } or { error, code }. */
export async function edit(dir: string, params: Record<string, unknown> = {}): Promise<Failure | Changed> {
  const checked = checkParams(params);
  if ('error' in checked) return { error: checked.error, code: 'bad-request' };
  const { spec, fields } = checked;
  const { target, failure } = await actions.withTarget(dir, textOf(params.remote) || null);
  if (failure) return failure;
  const repo = `${target.owner}/${target.repo}`;
  const answer = await restWrite(target, spec.method, spec.path(fields, repo), spec.body ? spec.body(fields) : null);
  if (!answer.ok) return editFailure(params.kind, answer);
  pr.info('[actions]', params.kind, repo);
  const changed: Changed = { ok: true, kind: params.kind, message: spec.done(fields) };
  return params.kind === 'dispatch' ? withStartedRun(changed, answer.json, target, repo) : changed;
}

// --- Downloads (the desktop only: main.js asks where, with the system's own dialog) ---

const isArtifactName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 255 && !hasControl(v, 0x1f);

/** A folder name for an artifact: its name without what a file system refuses. */
export function folderName(name: unknown): string {
  const cleaned = String(name)
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || 'artifact';
}

/** gh's download of an artifact into a folder: why it could not, or null. */
async function unpackArtifact(target: pr.ParsedRemote, runId: number, name: string, into: string): Promise<Failure | null> {
  let result: GhResult;
  try {
    result = await pr.run(['run', 'download', String(runId), '-R', pr.repoArg(target), `--name=${name}`, '--dir', into], { timeoutMs: 10 * 60_000 });
  } catch (err) {
    return actions.reword(pr.thrownFailure(err));
  }
  if (result.code !== 0) return actions.reword(pr.ghFailure(result, target), 'GitHub no longer has this artifact (it may have expired), or your account cannot see it.');
  return null;
}

/**
 * An artifact's files, into a folder named after it inside `destDir` (a
 * folder the user picked): gh downloads the artifact and unpacks it there.
 */
export async function downloadArtifact(dir: string, { remote = null, runId, name, destDir }: { remote?: string | null; runId?: unknown; name?: unknown; destDir?: unknown } = {}) {
  if (!isId(runId)) return { error: 'Not a workflow run', code: 'bad-request' };
  if (!isArtifactName(name)) return { error: 'Not an artifact', code: 'bad-request' };
  if (typeof destDir !== 'string' || !path.isAbsolute(destDir)) return { error: 'Not a folder', code: 'bad-request' };
  const { target, failure } = await actions.withTarget(dir, remote);
  if (failure) return failure;
  const into = path.join(destDir, folderName(name));
  if (fs.existsSync(into)) return { error: `${path.basename(into)} is already there. Choose another folder or move it first.`, code: 'exists' };
  const refused = await unpackArtifact(target, runId, name, into);
  return refused ?? { ok: true, path: into, message: `Downloaded ${name}.` };
}

/** A job's log as text, with its timestamps, into `filePath`. */
async function saveJobLog(dir: string, { remote, jobId, filePath }: { remote: string | null; jobId: unknown; filePath: string }) {
  if (!isId(jobId)) return { error: 'Not a job', code: 'bad-request' };
  const log = await actions.jobLog(dir, { remote, jobId });
  if (!('ok' in log) || !log.ok) return log;
  await fs.promises.writeFile(filePath, log.text);
  return { ok: true, path: filePath, message: log.truncated ? "Saved the end of the job's log (the app keeps the last 2 MB)." : "Saved the job's log." };
}

/** Why GitHub gave no log archive: gh's failure, in the words of this view when there is none. */
function noArchive(result: GhResult<Buffer>, target: pr.ParsedRemote): Failure {
  const failed = pr.ghFailure({ ...result, stdout: Buffer.isBuffer(result.stdout) ? result.stdout.toString('utf8') : result.stdout }, target);
  if (failed.code === 'not-found') return { error: 'GitHub has no logs of this run: they come once it has finished, and go when they are deleted or expire.', code: 'not-found' };
  return actions.reword(failed);
}

const isAttempt = (v: unknown): v is number => isWhole(v) && v >= 1 && v <= 100;

/** A run's (or one attempt's) log archive, as GitHub zips it, into `filePath`. */
async function saveRunLog(dir: string, { remote, runId, attempt, filePath }: { remote: string | null; runId: unknown; attempt: unknown; filePath: string }) {
  if (!isId(runId)) return { error: 'Not a workflow run', code: 'bad-request' };
  if (attempt !== null && !isAttempt(attempt)) return { error: 'Not an attempt', code: 'bad-request' };
  const { target, failure } = await actions.withTarget(dir, remote);
  if (failure) return failure;
  const ofAttempt = attempt ? `/attempts/${attempt}` : '';
  const logsPath = `repos/${target.owner}/${target.repo}/actions/runs/${runId}${ofAttempt}/logs`;
  let result: GhResult<Buffer>;
  try {
    result = await pr.run(['api', '--hostname', target.host, logsPath], { timeoutMs: 5 * 60_000, binary: true });
  } catch (err) {
    return actions.reword(pr.thrownFailure(err));
  }
  if (result.code !== 0) return noArchive(result, target);
  await fs.promises.writeFile(filePath, result.stdout);
  return { ok: true, path: filePath, message: "Saved the run's log archive." };
}

/**
 * A log into `filePath` (a file the user picked): a job's log as text, with
 * its timestamps, or a run's (or one attempt's) log archive as GitHub zips it.
 */
export async function saveLog(dir: string, { remote = null, jobId = null, runId = null, attempt = null, filePath }: { remote?: string | null; jobId?: unknown; runId?: unknown; attempt?: unknown; filePath?: unknown } = {}) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return { error: 'Not a file', code: 'bad-request' };
  if (jobId !== null) return saveJobLog(dir, { remote, jobId, filePath });
  return saveRunLog(dir, { remote, runId, attempt, filePath });
}

/** An artifact into `filePath`, as the zip GitHub keeps (a paired device takes one file, not the unpacked folder). */
export async function saveArtifactZip(dir: string, { remote = null, artifactId, filePath }: { remote?: string | null; artifactId: unknown; filePath: string }) {
  if (!isId(artifactId)) return { error: 'Not an artifact', code: 'bad-request' };
  const { target, failure } = await actions.withTarget(dir, remote);
  if (failure) return failure;
  let result: GhResult<Buffer>;
  try {
    result = await pr.run(['api', '--hostname', target.host, `repos/${target.owner}/${target.repo}/actions/artifacts/${artifactId}/zip`], { timeoutMs: 10 * 60_000, binary: true });
  } catch (err) {
    return actions.reword(pr.thrownFailure(err));
  }
  if (result.code !== 0) return actions.reword(pr.ghFailure({ ...result, stdout: result.stdout.toString('utf8') }, target), 'GitHub no longer has this artifact (it may have expired), or your account cannot see it.');
  await fs.promises.writeFile(filePath, result.stdout);
  return { ok: true, path: filePath, message: 'Saved the artifact.' };
}
