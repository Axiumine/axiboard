// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// github-checks.ts: the checks GitHub runs on a commit, as the factory waits for them: those of a pull request (check runs of
// Actions and of apps, and the older commit statuses), those of a commit, and the end of the log of one that failed.
import { str } from '../gql-read';
import { fields, list, number, ok, parse, target } from './gh-call';
import type { RunGh } from './gh-call';

/** One check that failed: its name and the page that shows it. */
interface FailedCheck {
  name: string;
  url: string;
}

/** What the checks of a commit say together: none at all, some still run, one failed (none runs any more), or all passed. */
interface Checks {
  state: 'none' | 'pending' | 'fail' | 'pass';
  /** The commit they ran on. */
  commit: string;
  failed: FailedCheck[];
}

/** One check in the form both kinds are read in; `id` tells it from one of another workflow that has the same name. */
interface Check extends FailedCheck {
  id: string;
  result: 'pending' | 'fail' | 'pass';
  at: string;
}

/** What a check run may end with that does not hold a merge back. */
const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const LOG_CHARS = 12_000;
const COMMIT_REF = /^[0-9a-f]{7,40}$/i;
const JOB_URL = /\/actions\/runs\/\d+\/job\/(\d+)/;

/** A check run (GitHub Actions, an app): its conclusion counts once it is completed. */
function checkRun(row: Record<string, unknown>): Check {
  const done = str(row.status).toUpperCase() === 'COMPLETED';
  const ended = PASSED.has(str(row.conclusion).toUpperCase()) ? 'pass' : 'fail';
  const name = str(row.name);
  return { id: `${str(row.workflowName)}/${name}`, name, url: str(row.detailsUrl ?? row.details_url), result: done ? ended : 'pending', at: str(row.startedAt ?? row.started_at) };
}

/** A commit status, the older kind: it has a state and no conclusion. */
function commitStatus(row: Record<string, unknown>): Check {
  const state = str(row.state).toUpperCase();
  const ended = state === 'SUCCESS' ? 'pass' : 'fail';
  const name = str(row.context);
  return { id: `/${name}`, name, url: str(row.targetUrl), result: state === 'PENDING' || state === 'EXPECTED' ? 'pending' : ended, at: str(row.startedAt) };
}

/** The checks as one answer: a check that ran again counts by its latest run. */
function verdict(commit: string, checks: Check[]): Checks {
  const latest = new Map<string, Check>();
  for (const check of checks) {
    const before = latest.get(check.id);
    if (before === undefined || check.at >= before.at) latest.set(check.id, check);
  }
  const all = [...latest.values()];
  const failed = all.filter((check) => check.result === 'fail').map(({ name, url }) => ({ name, url }));
  const ended = failed.length > 0 ? 'fail' : 'pass';
  const state = all.some((check) => check.result === 'pending') ? 'pending' : ended;
  return { state: all.length === 0 ? 'none' : state, commit, failed };
}

/** The checks of the head commit of a pull request, and which commit that is. */
async function prChecks(run: RunGh, repo: string, n: number): Promise<Checks> {
  const args = ['pr', 'view', number(n), '-R', target(repo).repo, '--json', 'headRefOid,statusCheckRollup'];
  const answer = fields(parse(await ok(run, args), 'the checks of the pull request'));
  const rows = list(answer.statusCheckRollup ?? []).map(fields);
  return verdict(
    str(answer.headRefOid),
    rows.map((row) => (row.__typename === 'StatusContext' ? commitStatus(row) : checkRun(row))),
  );
}

/** The check runs of a commit of the repository (its id). */
async function commitChecks(run: RunGh, repo: string, commit: string): Promise<Checks> {
  if (!COMMIT_REF.test(commit)) throw new Error(`Not a commit id: "${commit}".`);
  const t = target(repo);
  const args = ['api', `${t.apiBase}/commits/${commit}/check-runs?per_page=100`, ...t.hostArgs];
  const rows = list(fields(parse(await ok(run, args), 'the check runs')).check_runs ?? []).map(fields);
  return verdict(commit, rows.map(checkRun));
}

/** The end of the log of the failed steps of a job of GitHub Actions, by the address of its page; null for a check of another kind. */
async function checkLog(run: RunGh, repo: string, url: string): Promise<string | null> {
  const job = JOB_URL.exec(url)?.[1];
  if (job === undefined) return null;
  const log = await ok(run, ['run', 'view', '--job', number(Number(job)), '-R', target(repo).repo, '--log-failed'], { timeoutMs: 60_000 });
  return log.trim().slice(-LOG_CHARS);
}

export { checkLog, commitChecks, prChecks };
export type { Checks, FailedCheck };
