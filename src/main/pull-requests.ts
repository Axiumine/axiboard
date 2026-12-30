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
import { codeOf, fieldsOf, messageOf } from '../common/unknown-values';
import { buildPtyEnv } from './pty-env';
import { actionArgs, doneMessage, repoArg, validNumber } from './pull-requests-actions';
import { cleanGhText, GH_MISSING, ghFailure, thrownFailure } from './pull-requests-errors';
import { parseFileLines } from './pull-requests-files';
import { normalizePullRequest, repositoryInfo } from './pull-requests-normalize';
import type { ActionParams, GhLocation, GhResult, GhRunOptions, GitApi, GqlConnection, GqlData, GraphqlResult, InitContext, Logger, NormalizedPullRequest, ParsedRemote, PullRequestNode, RepositoryInfo, RepositoryNode, RepoTarget, RunGh, TargetResult, TargetSummary } from './pull-requests-types';
import { present } from '../common/present';

// find-binary is still CommonJS: a typed require keeps its load order.
interface FindBinaryApi {
  findBinary(name: string, opts?: { pathEnv?: string; exists?: (p: string) => boolean }): string | null;
  pathWithHomebrew(pathEnv?: string): string;
}
const { findBinary, pathWithHomebrew } = require('./find-binary') as FindBinaryApi;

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
      reject(codeOf(err) === 'ENOENT' ? missingError() : err);
      return;
    }
    const out: Buffer[] = [];
    const errOut: Buffer[] = [];
    let size = 0;
    let failure: Error | null = null;
    const stop = (err: Error) => {
      if (!failure) failure = err;
      try {
        child.kill('SIGTERM');
      } catch {}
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

/** { host, owner, repo } from an https://, ssh:// or scp-like (git@host:owner/repo) URL, or null. */
export function parseGitHubRemote(url: unknown): ParsedRemote | null {
  if (!url || typeof url !== 'string') return null;
  const text = url.trim();
  let m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(text);
  if (!m) m = /^(?:[^@\s/]+@)?([^:\s/]{2,}):(?!\/)(.+?)(?:\.git)?\/?$/.exec(text);
  if (!m) return null;
  let host = present(m[1], 'host').toLowerCase();
  // An ssh alias for a second account (Host github.com-work in ~/.ssh/config)
  // and GitHub's ssh-over-443 host are github.com to gh.
  if (host === 'ssh.github.com' || host.startsWith('github.com-')) host = 'github.com';
  const parts = present(m[2], 'path').split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = [present(parts[0], 'owner'), present(parts[1], 'repository')];
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { host, owner, repo };
}

/** github.com, GitHub Enterprise Cloud (*.ghe.com), and Enterprise servers with "github" in their name. */
export function isGitHubHost(host: string | null | undefined): boolean {
  if (!host) return false;
  return host === 'github.com' || host.endsWith('.ghe.com') || /(^|[.-])github([.-]|$)/.test(host);
}

/**
 * The GitHub remotes of a repository and the one to use: `remoteName` when it
 * is one of them, else the one `gh repo set-default` marked, else origin, else
 * upstream, else the first. Null when no remote is on GitHub.
 */
export async function resolveRepo(dir: string, remoteName?: string | null): Promise<RepoTarget | null> {
  const g = loadGit();
  const list = await g.remoteList(dir);
  const remotes: (ParsedRemote & { name: string })[] = [];
  for (const remote of list) {
    const parsed = parseGitHubRemote(remote.url);
    if (parsed && isGitHubHost(parsed.host)) remotes.push({ name: remote.name, ...parsed });
  }
  if (!remotes.length) return null;
  let chosen: (ParsedRemote & { name: string }) | null | undefined = remoteName ? remotes.find((r) => r.name === remoteName) : null;
  if (!chosen) {
    const config = await Promise.resolve(g.configListIncludes(dir)).catch(() => [] as { key: string; value: string }[]);
    for (const entry of config || []) {
      const m = /^remote\.(.+)\.gh-resolved$/.exec(entry.key || '');
      if (!m) continue;
      const remote = remotes.find((r) => r.name === m[1]);
      if (!remote) continue;
      const value = String(entry.value || '').trim();
      if (value === 'base') {
        chosen = remote;
        break;
      }
      // gh repo set-default can also name another repository on that host.
      const other = /^([\w.-]+)\/([\w.-]+)$/.exec(value);
      if (other) {
        chosen = { ...remote, owner: present(other[1], 'owner'), repo: present(other[2], 'repository') };
        break;
      }
    }
  }
  if (!chosen) chosen = remotes.find((r) => r.name === 'origin') || remotes.find((r) => r.name === 'upstream') || present(remotes[0], 'remote');
  return {
    remote: chosen.name,
    host: chosen.host,
    owner: chosen.owner,
    repo: chosen.repo,
    remotes: remotes.map((r) => ({ name: r.name, host: r.host, slug: `${r.owner}/${r.repo}` })),
  };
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
  // The shape of `data` is the one the caller's query asks GitHub for.
  let json: { errors?: ({ message?: string } | null)[]; data?: T | null } | null = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {}
  if (json && Array.isArray(json.errors) && json.errors.length) {
    return ghFailure(
      {
        code: 1,
        stderr: json.errors
          .map((e) => e && e.message)
          .filter(Boolean)
          .join('\n'),
      },
      target,
    );
  }
  if (result.code !== 0) return ghFailure(result, target);
  if (!json || !json.data) return { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' };
  if (repository && !fieldsOf(json.data).repository) return ghFailure({ code: 1, stderr: 'Could not resolve to a Repository' }, target);
  return { ok: true, data: json.data };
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

/** Every open pull request (drafts too), newest first, with the repository's merge settings. */
export async function listOpen(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const items: NormalizedPullRequest[] = [];
  let after: string | null | undefined = null;
  let info: RepositoryInfo | null = null;
  let totalCount = 0;
  let hasNextPage = false;
  let size = OPEN_PAGE_SIZE;
  for (let request = 0; request < MAX_OPEN_REQUESTS && items.length < MAX_OPEN; request++) {
    const answer: GraphqlResult<{ repository: RepositoryNode }> = await graphql(target, LIST_QUERY, {
      owner: target.owner,
      repo: target.repo,
      states: ['OPEN'],
      first: Math.min(size, MAX_OPEN - items.length),
      after,
    });
    // A busy repository can make GitHub give up on 100 at once (a 502 or 504
    // after about ten seconds): the same page again, in smaller ones.
    if (!answer.ok && size > MIN_OPEN_PAGE_SIZE && isGitHubTimeout(answer.error)) {
      size = Math.max(MIN_OPEN_PAGE_SIZE, Math.floor(size / 2));
      continue;
    }
    if (!answer.ok) return { ...answer, ...targetSummary(target) };
    const repository: RepositoryNode = answer.data.repository;
    if (!info) info = repositoryInfo(repository);
    const connection: GqlConnection<PullRequestNode> = repository.pullRequests || {};
    totalCount = connection.totalCount || 0;
    for (const node of connection.nodes || []) if (node) items.push(normalizePullRequest(node));
    hasNextPage = !!(connection.pageInfo && connection.pageInfo.hasNextPage);
    after = connection.pageInfo && connection.pageInfo.endCursor;
    if (!hasNextPage || !after) break;
  }
  return { ok: true, ...targetSummary(target), repo: info, items, totalCount, truncated: hasNextPage };
}

/** GitHub, or gh, gave up waiting: worth asking again for less. */
export function isGitHubTimeout(error: unknown): boolean {
  return /HTTP 50[234]|Bad Gateway|Gateway Time-?out|did not answer within|timed? ?out|Something went wrong while executing your query/i.test(String(error));
}

export function validCursor(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.length > 0 && value.length <= 500);
}

/** One page of closed and/or merged pull requests, newest first. */
export async function listPage(dir: string, { remote = null, states = PAGE_STATES, first = 10, after = null }: { remote?: string | null; states?: unknown; first?: unknown; after?: unknown } = {}) {
  const wanted = Array.isArray(states) ? [...new Set((states as unknown[]).map((s) => String(s).toUpperCase()))] : [];
  if (!wanted.length || !wanted.every((s) => PAGE_STATES.includes(s))) return { error: 'Only closed and merged pull requests come in pages', code: 'bad-request' };
  const size = Number(first);
  if (!Number.isInteger(size) || size < 1 || size > MAX_PAGE_SIZE) return { error: 'A page holds 1 to 100 pull requests', code: 'bad-request' };
  if (!validCursor(after)) return { error: 'Not a page cursor', code: 'bad-request' };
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
  const connection = answer.data.repository.pullRequests || {};
  return {
    ok: true,
    ...targetSummary(target),
    states: wanted,
    items: (connection.nodes || []).filter((node): node is PullRequestNode => !!node).map(normalizePullRequest),
    totalCount: connection.totalCount || 0,
    hasNextPage: !!(connection.pageInfo && connection.pageInfo.hasNextPage),
    endCursor: (connection.pageInfo && connection.pageInfo.endCursor) || null,
  };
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
