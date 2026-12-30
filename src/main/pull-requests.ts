// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pull-requests.js — the Git tab's Pull Requests view, through the GitHub CLI.
//
// The app keeps no GitHub credentials: `gh` already holds the user's login
// (github.com and Enterprise hosts alike), so every read and every action is a
// `gh` command. A gh installed on the computer comes first; without one the
// view runs the gh the app carries (resources/bin, scripts/after-pack-gh.js),
// which reads the same login (~/.config/gh and the system keychain):
//
//   - the list: `gh api graphql`, with the query and its variables as JSON on
//     stdin. GraphQL gives real cursors (`gh pr list` has no offset), so the
//     closed and merged pull requests come 10 at a time while the open ones are
//     all read, 100 per request;
//   - a pull request's files, each with its own patch: the REST endpoint
//     `pulls/{n}/files`, one JSON object per line through `--jq`;
//   - the actions: `gh pr merge | ready [--undo] | close | reopen`; every other
//     change (title, comments, reviews…) is in pull-request-edits.js.
//
// Every command names the repository with `-R` (or `--hostname` and the
// owner/name in the query) and runs outside the repository's folder, so `gh`
// never touches the local checkout: with `-R`, `gh pr merge --delete-branch`
// deletes the remote branch only, never the local one, and never checks out
// another branch under a running session. That also keeps `gh` from asking
// which of several remotes it should use.
//
// Only fixed arguments reach `gh`: actions and merge methods come from
// whitelists, the pull request number must be a positive integer and the head
// commit a full hash. Like git-graph-service.js this is a singleton set up with
// init(ctx), so tests can hand it a fake `runGh` and a fake `git`.

import cp from 'child_process';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import fs from 'fs';
import os from 'os';
import { locateCli } from './locate-cli';
import { findBinary, pathWithHomebrew } from './find-binary';
import { repositoryOf } from './pull-requests-repository';
import { codeOf, fieldsOf, isList, isRecord, messageOf } from '../common/unknown-values';
import { buildPtyEnv } from './pty-env';
import { actionArgs, doneMessage, repoArg, validNumber } from './pull-requests-actions';
import { cleanGhText, GH_MISSING, ghFailure, thrownFailure } from './pull-requests-errors';
import { parseFileLines } from './pull-requests-files';
import { normalizePullRequest, repositoryInfo } from './pull-requests-normalize';
import type { ActionParams, GhLocation, GhResult, GhRunOptions, GitApi, GqlConnection, GqlData, GraphqlResult, InitContext, Logger, NormalizedPullRequest, PullRequestNode, RepositoryInfo, RepositoryNode, RepoTarget, RunGh, TargetResult, TargetSummary } from './pull-requests-types';

export interface LocateGhOptions {
  override?: string | undefined;
  finder?: (name: string) => string | null;
  resourcesPath?: string | undefined;
  exists?: (p: string) => boolean;
  platform?: string;
}

export const READ_TIMEOUT_MS = 30_000;
export const FILES_TIMEOUT_MS = 60_000;
export const ACTION_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const OPEN_PAGE_SIZE = 100;
const MIN_OPEN_PAGE_SIZE = 25;
const MAX_OPEN = 1000; // open pull requests listed at most
const MAX_OPEN_REQUESTS = 40; // 1000 in pages of 25, the smallest
const MAX_PAGE_SIZE = 100;
const PAGE_STATES = ['CLOSED', 'MERGED'];

const NO_GITHUB_REMOTE = 'This repository has no GitHub remote.';

let log: Pick<Logger, 'info'> = { info() {} }; // only info is called here: init takes the caller's whole logger
let git: GitApi | null = null;
let runGh: RunGh = defaultRunGh;
let find: (name: string) => string | null = findBinary;
const inFlight = new Set<string>(); // repository folders with an action running

export function init(ctx: InitContext = {}): void {
  if (ctx.log) log = ctx.log;
  git = ctx.git || null;
  runGh = ctx.runGh || defaultRunGh;
  find = ctx.findBinary || findBinary;
  inFlight.clear();
}

function loadGit(): GitApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, as it was: git is loaded only when init gave no other
  if (!git) git = require('./git') as GitApi;
  return git;
}

// --- Running gh ---

export function ghEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  return {
    ...buildPtyEnv(source),
    PATH: pathWithHomebrew(source.PATH || ''),
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
    GH_SPINNER_DISABLED: '1',
    NO_COLOR: '1',
    CLICOLOR: '0',
    GH_PAGER: '',
    PAGER: 'cat',
  };
}

/**
 * The gh the view runs, as { path, source }: AXIBOARD_GH when it names one,
 * then a gh installed on the computer (PATH, then Homebrew's folders), then
 * the one in the app (resources/bin). Null when there is none.
 */
export function locateGh({ override = process.env.AXIBOARD_GH, finder = find, resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath, exists = fs.existsSync, platform = process.platform }: LocateGhOptions = {}): GhLocation | null {
  return locateCli('gh', { override, finder, resourcesPath, exists, platform });
}

function missingError(): Error & { code: string } {
  return Object.assign(new Error(GH_MISSING), { code: 'gh-missing' });
}

/**
 * Run gh with `args`, `input` on stdin; resolves to { stdout, stderr, code, gh }
 * whatever the exit code, `gh` being which one ran (locateGh). With `binary`
 * stdout stays a Buffer (a log archive, a zip).
 */
function defaultRunGh(args: string[], opts?: GhRunOptions & { binary?: false }): Promise<GhResult>;
function defaultRunGh(args: string[], opts: GhRunOptions & { binary: true }): Promise<GhResult<Buffer>>;
function defaultRunGh(args: string[], opts?: GhRunOptions): Promise<GhResult<string | Buffer>>;
function defaultRunGh(args: string[], { input = null, timeoutMs = READ_TIMEOUT_MS, binary = false, env = {} }: GhRunOptions = {}): Promise<GhResult<string | Buffer>> {
  const gh = locateGh();
  if (!gh) return Promise.reject(missingError());
  return new Promise((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = cp.spawn(gh.path, args, { cwd: os.tmpdir(), env: { ...ghEnv(), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      // What an executor throws rejects its promise.
      throw codeOf(err) === 'ENOENT' ? missingError() : err;
    }
    const out: Buffer[] = [];
    const errOut: Buffer[] = [];
    let size = 0;
    let failure: Error | null = null;
    const stop = (err: Error) => {
      if (!failure) failure = err;
      try {
        child.kill('SIGTERM');
      } catch {
        // It has ended already.
      }
    };
    const timer = setTimeout(() => stop(new Error(`gh did not answer within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) stop(new Error('gh answered with more data than the app reads'));
      else out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (errOut.length < 256) errOut.push(chunk);
    });
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(err.code === 'ENOENT' ? missingError() : err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (failure) {
        reject(failure);
        return;
      }
      const stdout = Buffer.concat(out);
      resolve({ stdout: binary ? stdout : stdout.toString('utf8'), stderr: Buffer.concat(errOut).toString('utf8'), code, gh });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input == null ? '' : input);
  });
}

// --- Which repository ---

/** The GitHub remotes of a repository and the one to use (pull-requests-repository.ts), as this app's git lists them. */
export async function resolveRepo(dir: string, remoteName?: string | null): Promise<RepoTarget | null> {
  return repositoryOf(loadGit(), dir, remoteName);
}

// --- Listing ---

const PR_FIELDS = `id number title url state isDraft createdAt updatedAt closedAt mergedAt
        author { login avatarUrl(size: 40) }
        headRefName headRefOid baseRefName isCrossRepository
        additions deletions changedFiles mergeable reviewDecision viewerDidAuthor
        viewerCanUpdate viewerCanReopen
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;

export const LIST_QUERY = `query($owner: String!, $repo: String!, $states: [PullRequestState!], $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner url viewerPermission
    mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod deleteBranchOnMerge
    pullRequests(states: $states, first: $first, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        ${PR_FIELDS}
      }
    }
  }
}`;

/** What gh printed of a GraphQL answer; `data` has the shape the caller's query asks GitHub for. */
interface GraphqlAnswer<T> {
  errors?: unknown;
  data?: T | null;
}

/** Nothing of an answer that is not a JSON object. */
function answerOf<T>(stdout: string): GraphqlAnswer<T> {
  const isAnswer = (value: unknown): value is GraphqlAnswer<T> => isRecord(value);
  try {
    const value: unknown = JSON.parse(stdout);
    return isAnswer(value) ? value : {};
  } catch {
    return {};
  }
}

/** What gh's answer to a GraphQL request says: the data, or why there is none. */
function graphqlResult<T>(result: GhResult, target: { host: string }, repository: boolean): GraphqlResult<T> {
  const { errors, data } = answerOf<T>(result.stdout);
  if (isList(errors) && errors.length) {
    const said = errors
      .map((e) => fieldsOf(e).message)
      .filter(Boolean)
      .join('\n');
    return ghFailure({ code: 1, stderr: said }, target);
  }
  if (result.code !== 0) return ghFailure(result, target);
  if (!data) return { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' };
  if (repository && !fieldsOf(data).repository) return ghFailure({ code: 1, stderr: 'Could not resolve to a Repository' }, target);
  return { ok: true, data };
}

/**
 * One GraphQL request through gh, `{ ok, data }` or an error result. A read
 * starts at `repository` and fails without one; a mutation passes
 * `{ repository: false }`. `env` is for a login that is not gh's own (GH_TOKEN).
 */
export async function graphql<T = GqlData>(target: { host: string }, query: string, variables: Record<string, unknown>, ...rest: [timeoutMs?: number, options?: { repository?: boolean; env?: Record<string, string> }]): Promise<GraphqlResult<T>> {
  const [timeoutMs = READ_TIMEOUT_MS, { repository = true, env } = {}] = rest;
  let result: GhResult;
  try {
    result = await runGh(['api', 'graphql', '--hostname', target.host, '--input', '-'], {
      input: JSON.stringify({ query, variables }),
      timeoutMs,
      ...(env && { env }),
    });
  } catch (err) {
    return thrownFailure(err);
  }
  return graphqlResult<T>(result, target, repository);
}

export function targetSummary(target: TargetSummary): TargetSummary {
  return { remote: target.remote, remotes: target.remotes };
}

export async function targetFor(dir: string, remote?: string | null): Promise<TargetResult> {
  try {
    const target = await resolveRepo(dir, remote || null);
    return target ? { target } : { failure: { error: NO_GITHUB_REMOTE, code: 'no-github-remote' } };
  } catch (err) {
    return { failure: { error: fieldsOf(err).message ? messageOf(err) : String(err), code: 'git-failed' } };
  }
}

/** The open pull requests as far as they are read, and where the next page starts. */
interface OpenList {
  items: NormalizedPullRequest[];
  info: RepositoryInfo | null;
  totalCount: number;
  hasNextPage: boolean;
  after: string | null | undefined;
}

function addOpenPage(list: OpenList, repository: RepositoryNode): void {
  if (!list.info) list.info = repositoryInfo(repository);
  const connection: GqlConnection<PullRequestNode> = repository.pullRequests || {};
  list.totalCount = connection.totalCount || 0;
  for (const node of connection.nodes || []) if (node) list.items.push(normalizePullRequest(node));
  list.hasNextPage = !!connection.pageInfo?.hasNextPage;
  list.after = connection.pageInfo?.endCursor;
}

/**
 * A busy repository can make GitHub give up on 100 at once (a 502 or 504 after about ten seconds): the size to ask the
 * same page again with, or null when the answer to one of `size` stands.
 */
function smallerPage(answer: GraphqlResult<unknown>, size: number): number | null {
  return !answer.ok && size > MIN_OPEN_PAGE_SIZE && isGitHubTimeout(answer.error) ? Math.max(MIN_OPEN_PAGE_SIZE, Math.floor(size / 2)) : null;
}

/** Every open pull request (drafts too), newest first, with the repository's merge settings. */
export async function listOpen(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const list: OpenList = { items: [], info: null, totalCount: 0, hasNextPage: false, after: null };
  let size = OPEN_PAGE_SIZE;
  for (let request = 0; request < MAX_OPEN_REQUESTS && list.items.length < MAX_OPEN; request++) {
    const answer: GraphqlResult<{ repository: RepositoryNode }> = await graphql(target, LIST_QUERY, {
      owner: target.owner,
      repo: target.repo,
      states: ['OPEN'],
      first: Math.min(size, MAX_OPEN - list.items.length),
      after: list.after,
    });
    const smaller = smallerPage(answer, size);
    if (smaller) {
      size = smaller;
      continue;
    }
    if (!answer.ok) return { ...answer, ...targetSummary(target) };
    addOpenPage(list, answer.data.repository);
    if (!list.hasNextPage || !list.after) break;
  }
  return { ok: true, ...targetSummary(target), repo: list.info, items: list.items, totalCount: list.totalCount, truncated: list.hasNextPage };
}

/** GitHub, or gh, gave up waiting: worth asking again for less. */
export function isGitHubTimeout(error: unknown): boolean {
  return /HTTP 50[234]|Bad Gateway|Gateway Time-?out|did not answer within|timed? ?out|Something went wrong while executing your query/i.test(String(error));
}

export function validCursor(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.length > 0 && value.length <= 500);
}

/** Why such a page cannot be read, or null when it can. */
function pageRefusal(wanted: string[], size: number, after: unknown): string | null {
  if (!wanted.length || !wanted.every((s) => PAGE_STATES.includes(s))) return 'Only closed and merged pull requests come in pages';
  if (!Number.isInteger(size) || size < 1 || size > MAX_PAGE_SIZE) return 'A page holds 1 to 100 pull requests';
  return validCursor(after) ? null : 'Not a page cursor';
}

/** One page of a repository's pull requests, as the view takes it. */
function listedPage(repository: RepositoryNode) {
  const connection: GqlConnection<PullRequestNode> = repository.pullRequests || {};
  return {
    items: (connection.nodes || []).filter((node): node is PullRequestNode => !!node).map(normalizePullRequest),
    totalCount: connection.totalCount || 0,
    hasNextPage: !!connection.pageInfo?.hasNextPage,
    endCursor: connection.pageInfo?.endCursor || null,
  };
}

/** The states asked for, each once, as GitHub writes them; none when what was sent is not a list. */
const statesOf = (states: unknown): string[] => (isList(states) ? [...new Set(states.map((s) => String(s).toUpperCase()))] : []);

/** One page of closed and/or merged pull requests, newest first. */
export async function listPage(dir: string, { remote = null, states = PAGE_STATES, first = 10, after = null }: { remote?: string | null; states?: unknown; first?: unknown; after?: unknown } = {}) {
  const wanted = statesOf(states);
  const size = Number(first);
  const refusal = pageRefusal(wanted, size, after);
  if (refusal) return { error: refusal, code: 'bad-request' };
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const answer = await graphql<{ repository: RepositoryNode }>(target, LIST_QUERY, {
    owner: target.owner,
    repo: target.repo,
    states: wanted,
    first: size,
    after: after || null,
  });
  if (!answer.ok) return { ...answer, ...targetSummary(target) };
  return { ok: true, ...targetSummary(target), states: wanted, ...listedPage(answer.data.repository) };
}

// --- Files ---

/** A pull request's changed files, each with its patch (null for binary files and very large diffs). */
export async function files(dir: string, { remote = null, number }: { remote?: string | null; number?: unknown } = {}) {
  const n = validNumber(number);
  if (!n) return { error: 'Not a pull request number', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  let result: GhResult;
  try {
    result = await runGh(['api', '--hostname', target.host, '--paginate', `repos/${target.owner}/${target.repo}/pulls/${n}/files?per_page=100`, '--jq', '.[] | {filename, previous_filename, status, additions, deletions, patch}'], { timeoutMs: FILES_TIMEOUT_MS });
  } catch (err) {
    return thrownFailure(err);
  }
  if (result.code !== 0) return ghFailure(result, target);
  return { ok: true, number: n, ...parseFileLines(result.stdout) };
}

/** Merge, convert to draft, mark ready for review, close or reopen one pull request. */
export async function runAction(dir: string, params: ActionParams = {}) {
  const { target, failure } = await targetFor(dir, params.remote || null);
  if (failure) return failure;
  const built = actionArgs(target, params);
  if (built.error !== undefined) return { error: built.error, code: 'bad-request' };
  if (inFlight.has(dir)) return { error: 'Another pull request action is still running for this repository.', code: 'busy' };
  inFlight.add(dir);
  try {
    const result = await runGh(built.args, { timeoutMs: ACTION_TIMEOUT_MS });
    if (result.code !== 0) return ghFailure(result, target);
    const text = cleanGhText(`${result.stderr || ''}\n${result.stdout || ''}`);
    log.info('[pull-requests]', params.action, `#${validNumber(params.number)}`, repoArg(target));
    return { ok: true, message: doneMessage(params.action, validNumber(params.number), text) };
  } catch (err) {
    return thrownFailure(err);
  } finally {
    inFlight.delete(dir);
  }
}

// --- For the sibling modules (pull-request-detail.js, pull-request-edits.js, actions.js) ---

/** Run gh through the runner init() set, so a test's fake gh answers for every module. */
export function run(args: string[], opts?: GhRunOptions & { binary?: false }): Promise<GhResult>;
export function run(args: string[], opts: GhRunOptions & { binary: true }): Promise<GhResult<Buffer>>;
export function run(args: string[], opts?: GhRunOptions): Promise<GhResult<string | Buffer>>;
export function run(args: string[], opts?: GhRunOptions): Promise<GhResult<string | Buffer>> {
  return runGh(args, opts);
}

/** One write at a time per key: a repository folder, as runAction uses it. False when one is running. */
export function claim(key: string): boolean {
  if (inFlight.has(key)) return false;
  inFlight.add(key);
  return true;
}

export function release(key: string): void {
  inFlight.delete(key);
}

export function info(...args: unknown[]): void {
  log.info(...args);
}

export { repoArg, validNumber } from './pull-requests-actions';
export { isGitHubHost, parseGitHubRemote } from './pull-requests-repository';
/** @public The tests read these from here, by a path knip does not follow. */
export { ACTIONS, actionArgs, MERGE_METHODS } from './pull-requests-actions';
export { ghFailure, thrownFailure } from './pull-requests-errors';
/** @public The tests read these from here, by a path knip does not follow. */
export { cleanGhText } from './pull-requests-errors';
export { parseFileLines } from './pull-requests-files';
export { repositoryInfo } from './pull-requests-normalize';
/** @public The tests read these from here, by a path knip does not follow. */
export { normalizePullRequest } from './pull-requests-normalize';
export type * from './pull-requests-types';
