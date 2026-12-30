// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pull-request-detail.js — what an open pull request shows in the Pull Requests
// view, as GitHub's own page does: its conversation (the description, the
// comments, the reviews and their threads, the events), its commits and their
// files, its checks and the log of a job, the files marked as viewed, and what
// the editors need (the branches for Change base, labels and people for the
// sidebar, a Markdown preview).
//
// Everything goes through pull-requests.js: the same gh, the same choice of
// remote, the same error words. Reads are GraphQL, the query and its variables
// as JSON on stdin; the REST calls (a commit's files, a job's log, the preview)
// put only validated numbers and hashes in their path, and the preview's text
// goes on stdin.

import * as pr from './pull-requests';
import { BRANCHES_QUERY, CHECKS_QUERY, COMMITS_QUERY, CONVERSATION_QUERY, LABELS_QUERY, TIMELINE_TYPES, USERS_QUERY, VIEWED_QUERY } from './pull-request-detail-queries';
import { pullRequestHead, reactions, reviewers, thread, timelineItem } from './pull-request-detail-shapes';
import type { Check, CheckNode, CommitNode, Connection, Failure, GhResult, GraphqlData, RepositoryData, Target, ThreadNode } from './pull-request-detail-types';

const MAX_COMMIT_PAGES = 3; // GitHub lists at most 250 commits of a pull request
const MAX_CHECK_PAGES = 5;
const MAX_VIEWED_PAGES = 30; // 3000 files, as many as GitHub lists
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_MARKDOWN = 65536; // GitHub's own limit for a body
const MAX_QUERY = 200;

// --- Reading ---

/** The repository the folder's remote names, then one GraphQL read with owner and name filled in. */
async function read(dir: string, remote: string | null | undefined, query: string, variables: Record<string, unknown> = {}): Promise<{ failure: Failure; target?: Target; data?: undefined } | { failure?: undefined; target: Target; data: GraphqlData }> {
  const { target, failure } = await pr.targetFor(dir, remote || null);
  if (failure) return { failure };
  const answer = await pr.graphql<GraphqlData>(target, query, { owner: target.owner, repo: target.repo, ...variables }, pr.READ_TIMEOUT_MS);
  if (!answer.ok) return { failure: answer, target };
  return { target, data: answer.data };
}

function pullRequestOf(data: GraphqlData | undefined) {
  return data?.repository.pullRequest;
}

type PullRequestAnswer = NonNullable<ReturnType<typeof pullRequestOf>>;

const NOT_FOUND = { error: 'GitHub does not know this repository or pull request, or your account cannot see it.', code: 'not-found' };
const BAD_NUMBER = { error: 'Not a pull request number', code: 'bad-request' };

function validQuery(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.length <= MAX_QUERY);
}

const asText = (value: unknown): string => String(value);

interface PullRequestParams {
  remote?: string | null;
  number?: unknown;
  after?: string | null;
}

/** One page of the timeline, as the view takes it. */
function timelineOf(node: PullRequestAnswer) {
  const connection = node.timelineItems || {};
  return {
    items: (connection.nodes || []).map(timelineItem).filter((item): item is NonNullable<typeof item> => !!item),
    // totalCount counts every kind of event, filteredCount only the kinds asked for.
    totalCount: connection.filteredCount || 0,
    hasNextPage: !!connection.pageInfo?.hasNextPage,
    endCursor: connection.pageInfo?.endCursor || null,
  };
}

function threadsOf(node: PullRequestAnswer) {
  return (node.reviewThreads?.nodes || []).filter((t): t is ThreadNode => !!t).map(thread);
}

/**
 * The conversation: the pull request itself (description, sidebar, what the
 * account may do), one page of its timeline, oldest first, and its review
 * threads. With `after` only the next page of the timeline comes.
 */
export async function conversation(dir: string, { remote = null, number, after = null }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  if (!pr.validCursor(after)) return { error: 'Not a page cursor', code: 'bad-request' };
  const full = !after;
  const { failure, data } = await read(dir, remote, CONVERSATION_QUERY, { number: n, after: after || null, full });
  if (failure) return failure;
  const node = pullRequestOf(data);
  if (!node) return NOT_FOUND;
  const result: {
    ok: true;
    number: number;
    timeline: ReturnType<typeof timelineOf>;
    pr?: ReturnType<typeof pullRequestHead>;
    threads?: ReturnType<typeof thread>[];
  } = { ok: true, number: n, timeline: timelineOf(node) };
  if (full) {
    result.pr = pullRequestHead(node);
    result.threads = threadsOf(node);
  }
  return result;
}

/** One connection of a pull request, read page after page: the query of its pages, and how many are read at most. */
interface PagedRead {
  dir: string;
  remote: string | null;
  query: string;
  number: number;
  maxPages: number;
}

/**
 * Reads the pages of a connection of the pull request: `take` reads each and gives the connection back, or null to
 * stop there. `truncated` says that GitHub had more.
 */
async function eachPage({ dir, remote, query, number, maxPages }: PagedRead, take: (node: PullRequestAnswer) => Connection<unknown> | null): Promise<{ failure: Failure; truncated?: undefined } | { failure?: undefined; truncated: boolean }> {
  let after: string | null | undefined = null;
  let hasNextPage = false;
  for (let page = 0; page < maxPages; page++) {
    const { failure, data } = await read(dir, remote, query, { number, after });
    if (failure) return { failure };
    const node = pullRequestOf(data);
    if (!node) return { failure: NOT_FOUND };
    const connection = take(node);
    if (!connection) break;
    hasNextPage = !!connection.pageInfo?.hasNextPage;
    after = connection.pageInfo?.endCursor;
    if (!hasNextPage || !after) break;
  }
  return { truncated: hasNextPage };
}

/** Who wrote a commit, by login or else by name, and their picture. */
function writerOf(author: CommitNode['author']) {
  return { author: author?.user?.login || author?.name || 'unknown', avatar: author?.user?.avatarUrl || null };
}

/** A commit of the pull request, as the view lists it. */
function commitOf(c: CommitNode) {
  return {
    oid: c.oid,
    short: c.abbreviatedOid || (c.oid || '').slice(0, 7),
    headline: c.messageHeadline || '',
    body: c.messageBody || '',
    date: c.committedDate || null,
    ...writerOf(c.author),
    url: c.url || '',
    checks: c.statusCheckRollup?.state || null,
  };
}

/** The pull request's commits, oldest first: at most the 250 GitHub lists. */
export async function commits(dir: string, { remote = null, number }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  const list: ReturnType<typeof commitOf>[] = [];
  let totalCount = 0;
  const { failure, truncated } = await eachPage({ dir, remote, query: COMMITS_QUERY, number: n, maxPages: MAX_COMMIT_PAGES }, (node) => {
    const connection: Connection<{ commit?: CommitNode | null }> = node.commits || {};
    totalCount = connection.totalCount || 0;
    for (const item of connection.nodes || []) {
      if (item?.commit) list.push(commitOf(item.commit));
    }
    return connection;
  });
  if (failure) return failure;
  return { ok: true, number: n, commits: list, totalCount, truncated };
}

/** One commit's files, each with its patch, in the shape of a pull request's files. */
export async function commitFiles(dir: string, { remote = null, sha }: { remote?: string | null; sha?: unknown } = {}) {
  if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return { error: 'Not a commit hash', code: 'bad-request' };
  const { target: t, failure } = await pr.targetFor(dir, remote || null);
  if (failure) return failure;
  let result: GhResult;
  try {
    result = await pr.run(['api', '--hostname', t.host, '--paginate', `repos/${t.owner}/${t.repo}/commits/${sha}?per_page=100`, '--jq', '.files[] | {filename, previous_filename, status, additions, deletions, patch}'], { timeoutMs: pr.FILES_TIMEOUT_MS });
  } catch (err) {
    return pr.thrownFailure(err) as Failure;
  }
  if (result.code !== 0) return pr.ghFailure(result, t) as Failure;
  return { ok: true, sha, ...pr.parseFileLines(result.stdout) };
}

type Bucket = 'pass' | 'fail' | 'pending' | 'skipped' | 'cancelled';

/** The bucket of a finished check run, by its conclusion; any other conclusion fails. */
const CONCLUDED = new Map<string | null, Bucket>([
  ['SUCCESS', 'pass'],
  ['NEUTRAL', 'pass'],
  ['SKIPPED', 'skipped'],
  ['CANCELLED', 'cancelled'],
  ['STALE', 'pending'],
]);

function statusBucket(state: string): Bucket {
  if (state === 'SUCCESS') return 'pass';
  return state === 'FAILURE' || state === 'ERROR' ? 'fail' : 'pending';
}

/**
 * pass, fail, pending, skipped or cancelled, the way gh pr checks sorts them:
 * a neutral conclusion passes, a required action or a timeout fails.
 */
export function checkBucket(kind: string, status: string, conclusion: string | null): Bucket {
  if (kind === 'status') return statusBucket(status);
  if (status !== 'COMPLETED') return 'pending';
  return CONCLUDED.get(conclusion) ?? 'fail';
}

/** What a check run's suite says of the workflow and the app that ran it. */
function runOrigin(node: CheckNode) {
  const suite = node.checkSuite || {};
  const run = suite.workflowRun || {};
  const app = suite.app?.name || '';
  return {
    group: run.workflow?.name || app,
    app,
    runId: run.databaseId || null,
    event: run.event || '',
    // The log and the re-runs are GitHub Actions' only.
    actions: !!run.databaseId,
  };
}

/** A check run of the Checks API, as GitHub Actions makes them. */
function runCheck(node: CheckNode): Check {
  const status = node.status || 'QUEUED';
  const conclusion = node.conclusion || null;
  return {
    kind: 'run',
    // A GitHub Actions check run's id is its job's id.
    id: node.databaseId || null,
    name: node.name || '',
    title: node.title || '',
    ...runOrigin(node),
    status,
    conclusion,
    bucket: checkBucket('run', status, conclusion),
    startedAt: node.startedAt || null,
    completedAt: node.completedAt || null,
    url: node.detailsUrl || '',
    required: !!node.isRequired,
  };
}

/** A commit status, as other services report theirs. */
function statusCheck(node: CheckNode): Check {
  const state = node.state || 'PENDING';
  return {
    kind: 'status',
    id: null,
    name: node.context || '',
    title: node.description || '',
    group: '',
    app: '',
    runId: null,
    event: '',
    status: state,
    conclusion: null,
    bucket: checkBucket('status', state, null),
    startedAt: node.createdAt || null,
    completedAt: null,
    url: node.targetUrl || '',
    required: !!node.isRequired,
    actions: false,
  };
}

export function checkOf(node: CheckNode | null | undefined): Check | null {
  if (!node) return null;
  if (node.__typename === 'CheckRun') return runCheck(node);
  return node.__typename === 'StatusContext' ? statusCheck(node) : null;
}

/** Whether `check` takes the place of `kept`, the one of its kind so far: it started later, or then has the higher id. */
function replaces(check: Check, kept: Check | undefined): boolean {
  if (!kept) return true;
  const started = check.startedAt || '';
  const before = kept.startedAt || '';
  return started > before || (started === before && (check.id || 0) > (kept.id || 0));
}

/**
 * The latest of each check, as GitHub's Checks tab and gh pr checks show
 * them: one commit can carry several runs of the same workflow (a push, a
 * reopen, a re-run), each with the same jobs. Same kind, group, name and
 * event: the one started last stays.
 */
export function latestChecks(list: Check[]): Check[] {
  const latest = new Map<string, Check>();
  for (const check of list) {
    const key = `${check.kind}|${check.group}|${check.name}|${check.event}`;
    if (replaces(check, latest.get(key))) latest.set(key, check);
  }
  // In GitHub's order, the first of each kept where it first came.
  const kept = new Set(latest.values());
  return list.filter((check) => kept.has(check));
}

function checksSummary(list: Check[]) {
  const summary: Record<string, number> = { pass: 0, fail: 0, pending: 0, skipped: 0, cancelled: 0 };
  for (const check of list) summary[check.bucket] = (summary[check.bucket] || 0) + 1;
  return summary;
}

/** The checks of one page, without what is neither a run nor a status. */
function checksOf(page: Connection<CheckNode>): Check[] {
  return (page.nodes || []).map((node) => checkOf(node)).filter((check) => check !== null);
}

/** The checks of the pull request's last commit, as GitHub's Checks tab lists them, with a count per state. */
export async function checks(dir: string, { remote = null, number }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  const list: Check[] = [];
  const head: { oid: string; rollup: string | null } = { oid: '', rollup: null };
  const { failure, truncated } = await eachPage({ dir, remote, query: CHECKS_QUERY, number: n, maxPages: MAX_CHECK_PAGES }, (node) => {
    head.oid = node.headRefOid || head.oid;
    const status = node.commits?.nodes?.[0]?.commit?.statusCheckRollup;
    if (!status) return null;
    head.rollup = status.state || null;
    const connection: Connection<CheckNode> = status.contexts || {};
    list.push(...checksOf(connection));
    return connection;
  });
  if (failure) return failure;
  const shown = latestChecks(list);
  return { ok: true, number: n, headOid: head.oid, rollup: head.rollup, checks: shown, summary: checksSummary(shown), truncated };
}

/**
 * A job's log as plain lines: no colours, no timestamp in front of each line
 * (unless `timestamps`, for the Actions view's own toggle), at most the last
 * MAX_LOG_BYTES.
 */
export function cleanLog(text: unknown, maxBytes: number = MAX_LOG_BYTES, { timestamps = false }: { timestamps?: boolean } = {}) {
  let log = asText(text || '').replace(/^\uFEFF/, '');
  let truncated = false;
  if (Buffer.byteLength(log) > maxBytes) {
    const buffer = Buffer.from(log);
    log = buffer.subarray(buffer.length - maxBytes).toString('utf8');
    const newline = log.indexOf('\n');
    if (newline >= 0) log = log.slice(newline + 1);
    truncated = true;
  }
  log = log
    .replace(/\r\n/g, '\n')
    // eslint-disable-next-line no-control-regex -- the escape character of a terminal's colours is what is looked for
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .split('\n')
    .map((line) => (timestamps ? line.replace(/^\uFEFF/, '') : line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+Z|Z) ?/, '')))
    .join('\n');
  return { text: log, truncated };
}

export function validJobId(value: unknown): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * gh's answer for a log's REST path. A recent gh holds back an answer with
 * terminal escapes (a log's colours) unless told to let them through, and an
 * older one knows no such flag: so it is asked for only when gh names it.
 * cleanLog takes the escapes off.
 */
export async function readLog(target: Target, apiPath: string): Promise<GhResult> {
  const args = ['api', '--hostname', target.host, apiPath];
  let result: GhResult = await pr.run(args, { timeoutMs: pr.FILES_TIMEOUT_MS });
  if (result.code !== 0 && /--allow-escape-sequences/.test(`${result.stderr || ''}${result.stdout || ''}`)) {
    result = await pr.run([...args, '--allow-escape-sequences'], { timeoutMs: pr.FILES_TIMEOUT_MS });
  }
  return result;
}

/** The log of one GitHub Actions job (once it has finished: GitHub keeps none of a running one). */
export async function jobLog(dir: string, { remote = null, jobId, timestamps = false }: { remote?: string | null; jobId?: unknown; timestamps?: unknown } = {}) {
  const id = validJobId(jobId);
  if (!id) return { error: 'Not a job', code: 'bad-request' };
  const { target: t, failure } = await pr.targetFor(dir, remote || null);
  if (failure) return failure;
  let result: GhResult;
  try {
    result = await readLog(t, `repos/${t.owner}/${t.repo}/actions/jobs/${id}/logs`);
  } catch (err) {
    return pr.thrownFailure(err) as Failure;
  }
  if (result.code !== 0) {
    const failed = pr.ghFailure(result, t) as Failure;
    if (failed.code === 'not-found') return { error: 'GitHub has no log of this job, or not yet: a log comes once the job has finished.', code: 'not-found' };
    return failed;
  }
  return { ok: true, jobId: id, ...cleanLog(result.stdout, MAX_LOG_BYTES, { timestamps: timestamps === true }) };
}

/** Which files of the pull request this account marked as viewed (or whose viewed mark a new change dismissed). */
export async function viewed(dir: string, { remote = null, number }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  const states: Record<string, string> = {};
  const { failure } = await eachPage({ dir, remote, query: VIEWED_QUERY, number: n, maxPages: MAX_VIEWED_PAGES }, (node) => {
    const connection = node.files || {};
    for (const file of connection.nodes || []) {
      if (file?.path && file.viewerViewedState && file.viewerViewedState !== 'UNVIEWED') states[file.path] = file.viewerViewedState;
    }
    return connection;
  });
  if (failure) return failure;
  return { ok: true, number: n, viewed: states };
}

/** A repository's branches, with its default one even when it is not among the first 100 by name, if it matches. */
function branchNames(repository: RepositoryData, wanted: string) {
  const defaultBranch = repository.defaultBranchRef?.name || null;
  const names = (repository.refs?.nodes || [])
    .filter((r) => !!r)
    .map((r) => r.name)
    .filter((name): name is string => !!name);
  if (defaultBranch && !names.includes(defaultBranch) && defaultBranch.toLowerCase().includes(wanted.toLowerCase())) names.unshift(defaultBranch);
  return { defaultBranch, branches: names };
}

/** The repository's branches matching `query` (at most 100, by name) and its default branch, for Change base. */
export async function branches(dir: string, { remote = null, query = null }: { remote?: string | null; query?: unknown } = {}) {
  if (!validQuery(query)) return { error: 'Not a branch search', code: 'bad-request' };
  const { failure, data } = await read(dir, remote, BRANCHES_QUERY, { query: query || null });
  if (failure) return failure;
  const { repository } = data;
  return { ok: true, ...branchNames(repository, typeof query === 'string' ? query : ''), totalCount: repository.refs?.totalCount || 0 };
}

interface CandidateNode {
  id?: string;
  name?: string | null;
  login?: string;
  color?: string | null;
  description?: string | null;
  avatarUrl?: string | null;
}

/** A label, or a person, as the sidebar offers it. */
function candidateOf(kind: 'labels' | 'users', node: CandidateNode) {
  if (kind === 'labels') return { id: node.id, name: node.name, color: node.color || '', description: node.description || '' };
  return { id: node.id, login: node.login, name: node.name || '', avatar: node.avatarUrl || null };
}

/** What a repository's answer offers of `kind`. */
function offered(repository: RepositoryData, kind: 'labels' | 'users') {
  const connection: Connection<CandidateNode> = (kind === 'labels' ? repository.labels : repository.assignableUsers) || {};
  const items = (connection.nodes || []).filter((node) => !!node).map((node) => candidateOf(kind, node));
  return { items, totalCount: connection.totalCount || 0 };
}

/** What the sidebar can add: the repository's labels, or the people who may be assigned or asked to review. */
export async function candidates(dir: string, { remote = null, kind, query = null }: { remote?: string | null; kind?: unknown; query?: unknown } = {}) {
  if (kind !== 'labels' && kind !== 'users') return { error: 'Only labels and users are offered', code: 'bad-request' };
  if (!validQuery(query)) return { error: 'Not a search', code: 'bad-request' };
  const { failure, data } = await read(dir, remote, kind === 'labels' ? LABELS_QUERY : USERS_QUERY, { query: query || null });
  if (failure) return failure;
  return { ok: true, kind, ...offered(data.repository, kind) };
}

/** GitHub's own HTML for a text being written, for the editor's Preview: mentions and #references as on GitHub. */
export async function renderMarkdown(dir: string, { remote = null, text }: { remote?: string | null; text?: unknown } = {}) {
  if (typeof text !== 'string' || text.length > MAX_MARKDOWN) return { error: 'The text is longer than GitHub allows', code: 'bad-request' };
  if (!text.trim()) return { ok: true, html: '' };
  const { target: t, failure } = await pr.targetFor(dir, remote || null);
  if (failure) return failure;
  let result: GhResult;
  try {
    result = await pr.run(['api', '--hostname', t.host, '--method', 'POST', 'markdown', '--input', '-'], {
      input: JSON.stringify({ text, mode: 'gfm', context: `${t.owner}/${t.repo}` }),
    });
  } catch (err) {
    return pr.thrownFailure(err) as Failure;
  }
  if (result.code !== 0) return pr.ghFailure(result, t) as Failure;
  return { ok: true, html: result.stdout };
}

// for actions.js: readLog, validJobId. Exported for tests: timelineItem, thread, pullRequestHead,
// reviewers, checkOf, checkBucket, latestChecks, cleanLog, reactions and the constants below.
export { timelineItem, thread, pullRequestHead, CONVERSATION_QUERY, COMMITS_QUERY, CHECKS_QUERY, MAX_LOG_BYTES, MAX_MARKDOWN };
/** @public The tests read these from here, by a path knip does not follow. */
export { reviewers, reactions, TIMELINE_TYPES };
