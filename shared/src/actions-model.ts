// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actions-model.js — what the Git tab's Actions view shows, as GitHub's own
// Actions tab does, from the answers of the GitHub REST API (actions.js in the
// desktop's main process normalises them): the state of a run, a job or a step
// and its words, the line under a run that says what started it, durations and
// sizes, the qualifiers of the run search ("is:failure branch:main"), the job
// graph rebuilt from the workflow file, the fields of "Run workflow", the kinds
// of log lines, and the addresses of the pages that stay on GitHub.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import { STATUSES, CONCLUSIONS, STATUS_FILTERS, STATE_WORDS, ACTIVE, BUCKET_WEIGHT, EVENTS, QUALIFIERS, GITHUB_PAGES } from './actions-tables';
import { parseQuery, queryString, setQualifier, runFilters } from './actions-search';
import { logLineKind, logLineText, logLines, missingStepLog, logTime } from './actions-logs';
import { INPUT_TYPES, MAX_INPUTS, dispatchFields, validateDispatch } from './actions-dispatch';
import { placeJobs, depthReader, addToColumn, graphEdges } from './actions-graph';
import { fileName, sortWorkflows, workflowStateText, badgeUrl, badgeMarkdown, parseActionsUrl, githubPage } from './actions-pages';
import { textOf } from './text-of';
import type { GraphDef } from './actions-graph';
import type { RunStateInfo, RunLike, JobLike, YamlJob, GraphNode, Graph } from './actions-types';

export type { StateBucket, RunStateInfo, RunLike, JobLike, ParsedQuery, DispatchField, YamlJob, GraphNode, Graph, LogLine } from './actions-types';

/** Whether an entry of a list is there: a list that came from outside may have gaps. */
const isThere = <T>(value: T | null | undefined): value is T => Boolean(value);

// --- States ---

/** { key, bucket, label, a11y, verb } of a run, a job or a step: the conclusion once it is completed, else the status. */
function runState(status: string | null | undefined, conclusion: string | null | undefined): RunStateInfo {
  const s = textOf(status || '').toLowerCase();
  const c = textOf(conclusion || '').toLowerCase();
  if (s === 'completed') {
    // Completed without a conclusion yet: GitHub is still wrapping it up.
    if (!c) return { key: 'in_progress', ...STATE_WORDS.in_progress };
    const done = STATE_WORDS[c];
    return done ? { key: c, ...done } : { key: 'neutral', ...STATE_WORDS.neutral };
  }
  const words = STATE_WORDS[s];
  return words && !CONCLUSIONS.includes(s) ? { key: s, ...words } : { key: 'queued', ...STATE_WORDS.queued };
}

function isActive(status: string | null | undefined): boolean {
  return ACTIVE.includes(textOf(status || '').toLowerCase());
}

function groupState(items: readonly ({ status?: string | null; conclusion?: string | null } | null | undefined)[] | null | undefined): RunStateInfo {
  const list = (items || []).filter(isThere);
  if (!list.length) return runState('pending', null);
  // Skipped weighs least: it speaks for the group only when nothing else is in it.
  let best = runState('completed', 'skipped');
  for (const item of list) {
    const state = runState(item.status, item.conclusion);
    if (BUCKET_WEIGHT[state.bucket] > BUCKET_WEIGHT[best.bucket]) best = state;
  }
  return best;
}

// --- Time and size ---

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/** Milliseconds from `start` to `end` (or `now` while it is still running), or null. */
function durationMs(start: string | null | undefined, end: string | null | undefined, now?: number): number | null {
  const a = parseTime(start);
  if (a === null) return null;
  const still = isFiniteNumber(now) ? now : null;
  const b = end ? parseTime(end) : still;
  if (b === null || b < a) return null;
  return b - a;
}

/** "45s", "3m 8s", "1h 2m": the way GitHub writes a run's or a job's duration. */
function formatDuration(ms: number | null | undefined): string {
  if (!isFiniteNumber(ms) || ms < 0) return '';
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/** The order sort() gives by default: by the text of each, code unit by code unit. */
const byText = (a: unknown, b: unknown): number => {
  const [x, y] = [textOf(a), textOf(b)];
  return Number(x > y) - Number(x < y);
};

/** How long a run took: from its start to its last update once it has finished, to `now` while it runs. */
function runDuration(run: RunLike | null | undefined, now?: number, jobs?: readonly (Pick<JobLike, 'completedAt'> | null | undefined)[]): number | null {
  if (!run) return null;
  const start = run.startedAt || run.createdAt;
  if (isActive(run.status)) return durationMs(start, null, now);
  // A run changes after it ends (its logs deleted, say): its jobs' ends, when known, say when it did.
  const ends = (jobs || [])
    .map((j) => j && j.completedAt)
    .filter(Boolean)
    .sort(byText);
  return durationMs(start, ends.length ? ends[ends.length - 1] : run.updatedAt, now);
}

/**
 * Whether a run's page should read it again: while it goes, and for a
 * couple of minutes after it ends while GitHub still shows one of its jobs
 * going (the run and its jobs are read together, and GitHub's copies catch
 * up a moment apart).
 */
function runStillGoing(run: RunLike | null | undefined, jobs?: readonly (Pick<JobLike, 'status'> | null | undefined)[], now?: number): boolean {
  if (!run) return false;
  if (isActive(run.status)) return true;
  const ended = Date.parse(run.updatedAt || '');
  const at = typeof now === 'number' ? now : Date.now();
  return Number.isFinite(ended) && at - ended < 120000 && (jobs || []).some((j) => j && isActive(j.status));
}

/** "512 B", "3.4 KB", "12.3 MB", "1.2 GB". */
function formatBytes(bytes: unknown): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')} ${units[unit]}`;
}

function shortSha(sha: string | null | undefined): string {
  return textOf(sha || '').slice(0, 7);
}

// --- What started a run ---

/** "pull request" for pull_request: how the run summary says "Triggered via …". */
function eventWords(event: string | null | undefined): string {
  return textOf(event || '').replace(/_/g, ' ');
}

/** What a line is written from: the run, who started it, and " by <who>" (both empty when nobody is named). */
type Told = { run: RunLike; who: string; by: string };

/** The line of an event about a pull request, with its number when the run names one. */
function pullLine({ run, by }: Told, numbered: string, bare: string): string {
  const pr = (run.pullRequests || [])[0];
  return pr ? `${numbered} #${pr.number}${by}` : `${bare}${by}`;
}

const pullRequestLine = (told: Told): string => pullLine(told, 'Pull request', 'Pull request');

const TRIGGERS: ReadonlyMap<unknown, (told: Told) => string> = new Map<unknown, (told: Told) => string>([
  ['push', ({ run, by }) => `Commit ${shortSha(run.sha)} pushed${by}`],
  ['pull_request', pullRequestLine],
  ['pull_request_target', pullRequestLine],
  ['pull_request_review', (told) => pullLine(told, 'Pull request review on', 'Pull request review')],
  ['pull_request_review_comment', (told) => pullLine(told, 'Review comment on', 'Review comment')],
  ['schedule', () => 'Scheduled'],
  ['workflow_dispatch', ({ by }) => `Manually run${by}`],
  ['merge_group', () => 'Merge group checks requested'],
  ['release', ({ run, by }) => (run.branch ? `Release ${run.branch}${by}` : `Release${by}`)],
  ['issue_comment', ({ by }) => `Issue comment${by}`],
  ['issues', ({ by }) => `Issue${by}`],
  ['workflow_run', ({ by }) => `Workflow run${by}`],
  ['repository_dispatch', ({ by }) => `Repository dispatch${by}`],
  ['dynamic', ({ who }) => (who ? `by ${who}` : 'Dynamic')],
]);

/** The line of an event with no words of its own: its name, capitalised. */
function namedLine({ run, by }: Told): string {
  const words = eventWords(run.event);
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}${by}` : by.trim();
}

/**
 * The line under a run in the list: "Commit abc1234 pushed by octocat",
 * "Pull request #12 by octocat", "Scheduled", "Manually run by octocat".
 * The REST API does not say what a pull request or an issue event did
 * (opened, synchronize…), so those lines name the event and who started it.
 */
function triggerText(run: RunLike | null | undefined): string {
  if (!run) return '';
  const who = run.triggeringActor || run.actor || '';
  const by = who ? ` by ${who}` : '';
  const line = TRIGGERS.get(run.event) ?? namedLine;
  return line({ run, who, by });
}

// --- The run search ---

/** Whether a run matches the free words of the search (GitHub's API has no text search: this looks through a loaded page). */
function matchesText(run: RunLike & { number?: number }, text: string): boolean {
  const words = textOf(text || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return true;
  const haystack = [run.title, run.workflow, run.branch, run.actor, run.triggeringActor, shortSha(run.sha), `#${run.number}`, triggerText(run)].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => haystack.includes(w));
}

// --- The job graph ---

/** The times among `values` that can be read. */
const readTimes = (values: (string | null | undefined)[]): number[] => values.map(parseTime).filter((time) => time !== null);

/** From the earliest of `starts` to the latest of `ends`, or null where one is missing or the end comes first. */
function spanBetween(starts: number[], ends: number[]): number | null {
  if (!starts.length || !ends.length) return null;
  const length = Math.max(...ends) - Math.min(...starts);
  return length < 0 ? null : length;
}

/** From the first start to the last end of some jobs (to `now` while one runs), in milliseconds, or null. */
function spanMs(jobs: JobLike[], now?: number): number | null {
  const starts = readTimes(jobs.map((job) => job.startedAt));
  if (!jobs.some((job) => isActive(job.status))) return spanBetween(starts, readTimes(jobs.map((job) => job.completedAt)));
  return spanBetween(starts, isFiniteNumber(now) ? [now] : []);
}

/**
 * The graph GitHub draws on a run's summary, rebuilt from the workflow
 * file's jobs (`yamlJobs`: { key, name, needs, matrix, uses }) and the jobs
 * the API lists (`apiJobs`: { id, name, status, conclusion, startedAt,
 * completedAt }).
 *
 * An API job belongs to the file's job whose display name (its `name:`, else
 * its key) it carries: the same name, the name and " (…)" for a matrix, the
 * name and " / …" for a reusable workflow's jobs, or the pattern of a name
 * with expressions. Jobs of the file that have not started yet stay in the
 * graph, waiting; API jobs that belong to none go to "Other jobs".
 *
 * Columns follow `needs`: a job stands one column right of the furthest job
 * it needs. Once the run has `finished`, a job of the file that never
 * started was skipped. Returns { columns: [[node]], edges: [{ from, to }], nodes }.
 */
function escapeRegExp(text: unknown): string {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A job's `name:` with `${{ … }}` in it as a pattern for the names GitHub gives it once evaluated. */
function namePattern(name: string): RegExp | null {
  const parts = textOf(name).split(/\$\{\{[\s\S]*?}}/);
  if (parts.length < 2) return null;
  // eslint-disable-next-line security/detect-non-literal-regexp -- each part of the job's name is escaped, and only `.+?` stands between them
  return new RegExp(`^${parts.map(escapeRegExp).join('.+?')}$`);
}

/** A node for each job of the file, with no job of the run in it yet. */
function graphDefs(defs: YamlJob[]): GraphDef[] {
  return defs.map((def) => ({
    key: def.key,
    name: def.name || def.key,
    needs: (def.needs || []).filter((n) => defs.some((d) => d.key === n)),
    matrix: !!def.matrix,
    reusable: !!def.uses,
    pattern: def.name ? namePattern(def.name) : null,
    jobs: [],
  }));
}

/** The state of a job of the file that no job of the run belongs to: skipped once the run is over, else still waiting. */
function idleState(finished?: boolean): RunStateInfo {
  return finished ? runState('completed', 'skipped') : runState('pending', null);
}

/** The node of a job of the workflow file, with the jobs of the run that belong to it. */
function defNode(node: GraphDef, column: number, now?: number, finished?: boolean): GraphNode {
  const state = node.jobs.length ? groupState(node.jobs) : idleState(finished);
  const single = node.jobs.length <= 1 && !node.matrix && !node.reusable;
  let name = node.name;
  // A name with expressions shows as GitHub evaluated it for a lone job, as its key for a group.
  if (node.pattern) {
    const lone = single ? node.jobs.at(0) : undefined;
    name = lone ? lone.name : node.key;
  }
  const loneKind = single ? 'job' : 'matrix';
  return {
    key: node.key,
    name,
    needs: node.needs,
    group: !single,
    kind: node.reusable ? 'reusable' : loneKind,
    jobs: node.jobs,
    state,
    durationMs: spanMs(node.jobs, now),
    done: node.jobs.filter((j) => !isActive(j.status)).length,
    column,
  };
}

/** The node of a job of the run that the workflow file has no job for. */
function otherNode(job: JobLike, place: { column: number; other: boolean }, now?: number): GraphNode {
  return {
    key: `job:${job.id}`,
    name: job.name,
    needs: [],
    group: false,
    kind: 'job',
    other: place.other,
    jobs: [job],
    state: runState(job.status, job.conclusion),
    durationMs: durationMs(job.startedAt, job.completedAt, now),
    done: isActive(job.status) ? 0 : 1,
    column: place.column,
  };
}

function graphLayout(yamlJobs: readonly (YamlJob | null | undefined)[] | null | undefined, apiJobs: readonly (JobLike | null | undefined)[] | null | undefined, now?: number, finished?: boolean): Graph {
  const defs = (yamlJobs || []).filter((j): j is YamlJob => !!(j && j.key));
  const jobs = (apiJobs || []).filter(isThere);
  const nodes = graphDefs(defs);
  const taken = placeJobs(nodes, jobs);
  const depthOf = depthReader(nodes);
  const out: GraphNode[] = nodes.map((node) => defNode(node, depthOf(node), now, finished));
  const others = jobs.filter((j) => !taken.has(j));
  const columns: GraphNode[][] = [];
  for (const node of out) addToColumn(columns, node);
  if (others.length) {
    const column = defs.length ? columns.length : 0;
    for (const job of others) {
      const node = otherNode(job, { column, other: defs.length > 0 }, now);
      out.push(node);
      addToColumn(columns, node);
    }
  }
  return { columns: columns.filter(Boolean), edges: graphEdges(out), nodes: out };
}

// --- Usage ---

/** The run time of each job and their sum, as a run's Usage page shows them. */
function usageRows(jobs: readonly (JobLike | null | undefined)[] | null | undefined, now?: number): { rows: { id: number; name: string; state: RunStateInfo; ms: number | null }[]; total: number } {
  const rows = (jobs || []).filter(isThere).map((job) => ({
    id: job.id,
    name: job.name,
    state: runState(job.status, job.conclusion),
    ms: durationMs(job.startedAt, job.completedAt, now),
  }));
  const total = rows.reduce((sum, row) => sum + (row.ms || 0), 0);
  return { rows, total };
}

export {
  STATUSES,
  CONCLUSIONS,
  STATUS_FILTERS,
  STATE_WORDS,
  EVENTS,
  QUALIFIERS,
  INPUT_TYPES,
  MAX_INPUTS,
  GITHUB_PAGES,
  runState,
  isActive,
  groupState,
  durationMs,
  formatDuration,
  runDuration,
  runStillGoing,
  formatBytes,
  shortSha,
  eventWords,
  triggerText,
  parseQuery,
  queryString,
  setQualifier,
  runFilters,
  matchesText,
  fileName,
  sortWorkflows,
  workflowStateText,
  badgeUrl,
  badgeMarkdown,
  dispatchFields,
  validateDispatch,
  namePattern,
  graphLayout,
  usageRows,
  logLineKind,
  logLineText,
  logLines,
  logTime,
  missingStepLog,
  parseActionsUrl,
  githubPage,
};
