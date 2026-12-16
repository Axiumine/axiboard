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
import path from 'path';
import { buildPtyEnv } from './pty-env';

// find-binary is still CommonJS: a typed require keeps its load order.
interface FindBinaryApi {
  findBinary(name: string, opts?: { pathEnv?: string; exists?: (p: string) => boolean }): string | null;
  pathWithHomebrew(pathEnv?: string): string;
}
const { findBinary, pathWithHomebrew } = require('./find-binary') as FindBinaryApi;

/** An error result, in words the view can show as they are. */
export interface ErrorResult {
  ok?: false;
  error: string;
  code: string;
}

/** Which gh ran: its path and where it came from (locateGh). */
export interface GhLocation {
  path: string;
  source: 'override' | 'installed' | 'bundled';
}

export interface GhRunOptions {
  input?: string | null;
  timeoutMs?: number;
  binary?: boolean;
  env?: Record<string, string>;
}

/** What a gh run gives back whatever the exit code; stdout is a Buffer with `binary`. */
export interface GhResult<Out extends string | Buffer = string> {
  stdout: Out;
  stderr: string;
  code: number | null;
  gh?: GhLocation | null;
}

/** The runner of gh commands (defaultRunGh, or a test's fake gh through init()). */
export interface RunGh {
  (args: string[], opts?: GhRunOptions & { binary?: false }): Promise<GhResult>;
  (args: string[], opts: GhRunOptions & { binary: true }): Promise<GhResult<Buffer>>;
  (args: string[], opts?: GhRunOptions): Promise<GhResult<string | Buffer>>;
}

/** What ghFailure reads of a gh run (a GraphQL error is wrapped into one). */
export interface GhFailureInput {
  stdout?: string | Buffer;
  stderr?: string;
  code: number | null;
  gh?: GhLocation | null;
}

export interface Logger {
  info(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface GitRemoteEntry {
  name: string;
  url: string | null;
  pushUrl?: string | null;
}

/** What this module uses of ./git, which is not converted yet. */
export interface GitApi {
  remoteList(dir: string): Promise<GitRemoteEntry[]>;
  configListIncludes(dir: string): Promise<{ key: string; value: string }[]> | { key: string; value: string }[];
}

export interface InitContext {
  log?: Logger;
  git?: GitApi | null;
  runGh?: RunGh;
  findBinary?: (name: string) => string | null;
}

export interface ParsedRemote {
  host: string;
  owner: string;
  repo: string;
}

export interface RemoteSummary {
  name: string;
  host: string;
  slug: string;
}

/** The repository a view talks to, with the GitHub remotes it could have used. */
export interface RepoTarget extends ParsedRemote {
  remote: string;
  remotes: RemoteSummary[];
}

export interface TargetSummary {
  remote: string;
  remotes: RemoteSummary[];
}

/** { target } or { failure }: what targetFor gives back. */
export type TargetResult =
  | { target: RepoTarget; failure?: undefined }
  | { failure: ErrorResult; target?: undefined };

/** The GraphQL `data` of an answer; callers name the shape they asked for. */
export type GqlData = { [key: string]: unknown };

export type GraphqlResult<T = GqlData> = { ok: true; data: T } | ErrorResult;

/** A GraphQL connection as GitHub answers it. */
export interface GqlConnection<T> {
  totalCount?: number;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
  nodes?: (T | null)[] | null;
}

export interface PullRequestNode {
  id?: string | null;
  number: number;
  title?: string | null;
  url?: string | null;
  state?: string;
  isDraft?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  closedAt?: string | null;
  mergedAt?: string | null;
  author?: { login?: string | null; avatarUrl?: string | null } | null;
  headRefName?: string | null;
  headRefOid?: string | null;
  baseRefName?: string | null;
  isCrossRepository?: boolean | null;
  additions?: number | null;
  deletions?: number | null;
  changedFiles?: number | null;
  mergeable?: string | null;
  reviewDecision?: string | null;
  viewerDidAuthor?: boolean | null;
  viewerCanUpdate?: boolean | null;
  viewerCanReopen?: boolean | null;
  commits?: { nodes?: ({ commit?: { statusCheckRollup?: { state?: string | null } | null } | null } | null)[] | null } | null;
}

export interface NormalizedPullRequest {
  id: string;
  number: number;
  title: string;
  url: string;
  state: string | undefined;
  isDraft: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  closedAt: string | null;
  mergedAt: string | null;
  author: string;
  authorAvatar: string | null;
  head: string;
  headOid: string;
  base: string;
  crossRepository: boolean;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: string;
  reviewDecision: string | null;
  checks: string | null;
  viewerDidAuthor: boolean;
  viewerCanUpdate: boolean;
  viewerCanReopen: boolean;
}

/** The repository node of the list query. */
export interface RepositoryNode {
  nameWithOwner?: string | null;
  url?: string | null;
  viewerPermission?: string | null;
  mergeCommitAllowed?: boolean | null;
  squashMergeAllowed?: boolean | null;
  rebaseMergeAllowed?: boolean | null;
  viewerDefaultMergeMethod?: string | null;
  deleteBranchOnMerge?: boolean | null;
  pullRequests?: GqlConnection<PullRequestNode> | null;
}

export interface RepositoryInfo {
  nameWithOwner: string;
  url: string;
  permission: string | null;
  canWrite: boolean;
  mergeMethods: string[];
  defaultMethod: string | null;
  deleteBranchOnMerge: boolean;
}

/** One changed file of a pull request, in History's shape. */
export interface PullRequestFile {
  path: string;
  oldPath: string | null;
  status: string;
  insertions: number;
  deletions: number;
  patch: string | null;
  tooLarge: boolean;
}

/** The parameters of an action; every field is checked by actionArgs. */
export interface ActionParams {
  remote?: string | null;
  number?: unknown;
  action?: unknown;
  method?: unknown;
  deleteBranch?: unknown;
  headOid?: unknown;
}

export type ActionArgs = { args: string[]; error?: undefined } | { error: string; args?: undefined };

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
const MAX_PATCH_BYTES = 4 * 1024 * 1024; // all the patches of one pull request together
const MAX_FILES = 3000; // what GitHub itself lists at most
export const MERGE_METHODS: string[] = ['merge', 'squash', 'rebase'];
export const ACTIONS: string[] = ['merge', 'draft', 'ready', 'close', 'reopen'];
const PAGE_STATES = ['CLOSED', 'MERGED'];
const WRITE_PERMISSIONS = new Set<string | null>(['ADMIN', 'MAINTAIN', 'WRITE']);

const GH_MISSING = 'The GitHub CLI (gh) is needed to list pull requests. Install it with "brew install gh", then sign in with "gh auth login".';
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
  const exe = platform === 'win32' ? 'gh.exe' : 'gh';
  if (override && exists(override)) return { path: override, source: 'override' };
  const installed = finder(exe);
  if (installed) return { path: installed, source: 'installed' };
  const bundled = resourcesPath ? path.join(resourcesPath, 'bin', exe) : null;
  if (bundled && exists(bundled)) return { path: bundled, source: 'bundled' };
  return null;
}

function missingError(): Error & { code: string } {
  const err = new Error(GH_MISSING) as Error & { code: string };
  err.code = 'gh-missing';
  return err;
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
      reject((err as NodeJS.ErrnoException).code === 'ENOENT' ? missingError() : err);
      return;
    }
    const out: Buffer[] = [];
    const errOut: Buffer[] = [];
    let size = 0;
    let failure: Error | null = null;
    const stop = (err: Error) => { if (!failure) failure = err; try { child.kill('SIGTERM'); } catch {} };
    const timer = setTimeout(() => stop(new Error(`gh did not answer within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) stop(new Error('gh answered with more data than the app reads'));
      else out.push(chunk);
    });
    child.stderr.on('data', (chunk) => { if (errOut.length < 256) errOut.push(chunk); });
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(err.code === 'ENOENT' ? missingError() : err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (failure) { reject(failure); return; }
      const stdout = Buffer.concat(out);
      resolve({ stdout: binary ? stdout : stdout.toString('utf8'), stderr: Buffer.concat(errOut).toString('utf8'), code, gh });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input == null ? '' : input);
  });
}

/** gh's own words, without colours, the ✓/X/! it puts in front, or the GraphQL wrapping of an API error. */
export function cleanGhText(text?: unknown): string {
  return String(text || '')
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .split('\n')
    .map(line => line
      .replace(/^\s*(?:[✓✔✗✘!X]|gh:)\s+/u, '')
      // "GraphQL: Head branch was modified. (mergePullRequest)"
      .replace(/^GraphQL:\s*/, '')
      .replace(/\s*\([a-z]+[A-Z][A-Za-z]*\)$/, '')
      .trim())
    .filter(Boolean)
    .join('\n');
}

/** An error result for a gh run that failed, in words the view can show as they are. */
export function ghFailure(result: GhFailureInput, target?: { host?: string } | null): ErrorResult {
  const text = cleanGhText(`${result.stderr || ''}\n${result.code ? '' : result.stdout || ''}`);
  if (result.code === 4 || /gh auth login|not logged in|authentication required|HTTP 401|Bad credentials/i.test(text)) {
    const host = target && target.host && target.host !== 'github.com' ? ` --hostname ${target.host}` : '';
    // The gh in the app is not on PATH: the command names it in full.
    const error = result.gh && result.gh.source === 'bundled'
      ? `Sign in to GitHub: in a terminal, run "${result.gh.path}" auth login${host}, then try again.`
      : `Sign in to GitHub with "gh auth login${host}" in a terminal, then try again.`;
    return { error, code: 'gh-auth' };
  }
  // --match-head-commit: the branch moved on since the list was read.
  if (/Head branch was modified/i.test(text)) {
    return { error: 'New commits reached the branch since the list was read. Look at them, then merge again.', code: 'gh-failed' };
  }
  if (/Could not resolve to a (Repository|PullRequest)|HTTP 404/i.test(text)) {
    return { error: 'GitHub does not know this repository or pull request, or your account cannot see it.', code: 'not-found' };
  }
  return { error: text || `gh stopped with exit code ${result.code}`, code: 'gh-failed' };
}

/** A thrown error (gh missing, timed out, could not start) as a result. */
export function thrownFailure(err: unknown): ErrorResult {
  const e = err as { code?: unknown; message?: unknown } | null | undefined;
  if (e && e.code === 'gh-missing') return { error: GH_MISSING, code: 'gh-missing' };
  return { error: ((e && e.message) as string) || String(err), code: 'gh-failed' };
}

// --- Which repository ---

/** { host, owner, repo } from an https://, ssh:// or scp-like (git@host:owner/repo) URL, or null. */
export function parseGitHubRemote(url: unknown): ParsedRemote | null {
  if (!url || typeof url !== 'string') return null;
  const text = url.trim();
  let m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(text);
  if (!m) m = /^(?:[^@\s/]+@)?([^:\s/]{2,}):(?!\/)(.+?)(?:\.git)?\/?$/.exec(text);
  if (!m) return null;
  let host = m[1].toLowerCase();
  // An ssh alias for a second account (Host github.com-work in ~/.ssh/config)
  // and GitHub's ssh-over-443 host are github.com to gh.
  if (host === 'ssh.github.com' || host.startsWith('github.com-')) host = 'github.com';
  const parts = m[2].split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { host, owner, repo };
}

/** github.com, GitHub Enterprise Cloud (*.ghe.com), and Enterprise servers with "github" in their name. */
export function isGitHubHost(host: string | null | undefined): boolean {
  if (!host) return false;
  return host === 'github.com' || host.endsWith('.ghe.com') || /(^|[.-])github([.-]|$)/.test(host);
}

/** -R's value: OWNER/REPO on github.com, HOST/OWNER/REPO elsewhere. */
export function repoArg(target: ParsedRemote): string {
  return target.host === 'github.com' ? `${target.owner}/${target.repo}` : `${target.host}/${target.owner}/${target.repo}`;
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
  let chosen: (ParsedRemote & { name: string }) | null | undefined = remoteName ? remotes.find(r => r.name === remoteName) : null;
  if (!chosen) {
    const config = await Promise.resolve(g.configListIncludes(dir)).catch(() => [] as { key: string; value: string }[]);
    for (const entry of config || []) {
      const m = /^remote\.(.+)\.gh-resolved$/.exec(entry.key || '');
      if (!m) continue;
      const remote = remotes.find(r => r.name === m[1]);
      if (!remote) continue;
      const value = String(entry.value || '').trim();
      if (value === 'base') { chosen = remote; break; }
      // gh repo set-default can also name another repository on that host.
      const other = /^([\w.-]+)\/([\w.-]+)$/.exec(value);
      if (other) { chosen = { ...remote, owner: other[1], repo: other[2] }; break; }
    }
  }
  if (!chosen) chosen = remotes.find(r => r.name === 'origin') || remotes.find(r => r.name === 'upstream') || remotes[0];
  return {
    remote: chosen.name,
    host: chosen.host,
    owner: chosen.owner,
    repo: chosen.repo,
    remotes: remotes.map(r => ({ name: r.name, host: r.host, slug: `${r.owner}/${r.repo}` })),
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
export async function graphql<T = GqlData>(target: { host: string }, query: string, variables: Record<string, unknown>, timeoutMs = READ_TIMEOUT_MS, { repository = true, env }: { repository?: boolean; env?: Record<string, string> } = {}): Promise<GraphqlResult<T>> {
  let result: GhResult;
  try {
    result = await runGh(['api', 'graphql', '--hostname', target.host, '--input', '-'], {
      input: JSON.stringify({ query, variables }), timeoutMs, ...(env && { env }),
    });
  } catch (err) {
    return thrownFailure(err);
  }
  let json: { errors?: ({ message?: string } | null)[]; data?: Record<string, unknown> | null } | null = null;
  try { json = JSON.parse(result.stdout); } catch {}
  if (json && Array.isArray(json.errors) && json.errors.length) {
    return ghFailure({ code: 1, stderr: json.errors.map(e => e && e.message).filter(Boolean).join('\n') }, target);
  }
  if (result.code !== 0) return ghFailure(result, target);
  if (!json || !json.data) return { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' };
  if (repository && !json.data.repository) return ghFailure({ code: 1, stderr: 'Could not resolve to a Repository' }, target);
  return { ok: true, data: json.data as T };
}

export function normalizePullRequest(node: PullRequestNode): NormalizedPullRequest {
  const commit = node.commits && node.commits.nodes && node.commits.nodes[0] && node.commits.nodes[0].commit;
  return {
    id: node.id || '',
    number: node.number,
    title: node.title || '',
    url: node.url || '',
    state: node.state, // OPEN | CLOSED | MERGED
    isDraft: !!node.isDraft,
    createdAt: node.createdAt || null,
    // What the search has read of it is read again once this moves on (pull-request-search.js).
    updatedAt: node.updatedAt || null,
    closedAt: node.closedAt || null,
    mergedAt: node.mergedAt || null,
    author: (node.author && node.author.login) || 'ghost',
    // The People filter's menu shows it.
    authorAvatar: (node.author && node.author.avatarUrl) || null,
    head: node.headRefName || '',
    headOid: node.headRefOid || '',
    base: node.baseRefName || '',
    crossRepository: !!node.isCrossRepository,
    additions: node.additions || 0,
    deletions: node.deletions || 0,
    changedFiles: node.changedFiles || 0,
    mergeable: node.mergeable || 'UNKNOWN', // MERGEABLE | CONFLICTING | UNKNOWN
    reviewDecision: node.reviewDecision || null, // APPROVED | CHANGES_REQUESTED | REVIEW_REQUIRED
    checks: (commit && commit.statusCheckRollup && commit.statusCheckRollup.state) || null,
    viewerDidAuthor: !!node.viewerDidAuthor,
    // The pencil beside the title, Reopen in the "…" menu. The rest of what an
    // open pull request needs (merge state, counts) comes with its
    // conversation (pull-request-detail.js): computed by GitHub for each pull
    // request, it would make a page of 100 too slow for GitHub's time limit.
    viewerCanUpdate: !!node.viewerCanUpdate,
    viewerCanReopen: !!node.viewerCanReopen,
  };
}

export function repositoryInfo(repository: RepositoryNode): RepositoryInfo {
  const mergeMethods: string[] = [];
  if (repository.mergeCommitAllowed) mergeMethods.push('merge');
  if (repository.squashMergeAllowed) mergeMethods.push('squash');
  if (repository.rebaseMergeAllowed) mergeMethods.push('rebase');
  const preferred = String(repository.viewerDefaultMergeMethod || '').toLowerCase();
  const permission = repository.viewerPermission || null;
  return {
    nameWithOwner: repository.nameWithOwner || '',
    url: repository.url || '',
    permission,
    canWrite: WRITE_PERMISSIONS.has(permission),
    mergeMethods,
    defaultMethod: mergeMethods.includes(preferred) ? preferred : (mergeMethods[0] || null),
    deleteBranchOnMerge: !!repository.deleteBranchOnMerge,
  };
}

export function targetSummary(target: TargetSummary): TargetSummary {
  return { remote: target.remote, remotes: target.remotes };
}

export async function targetFor(dir: string, remote?: string | null): Promise<TargetResult> {
  try {
    const target = await resolveRepo(dir, remote || null);
    return target ? { target } : { failure: { error: NO_GITHUB_REMOTE, code: 'no-github-remote' } };
  } catch (err) {
    return { failure: { error: (err as Error).message || String(err), code: 'git-failed' } };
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
      owner: target.owner, repo: target.repo, states: ['OPEN'], first: Math.min(size, MAX_OPEN - items.length), after,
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
function isGitHubTimeout(error: unknown): boolean {
  return /HTTP 50[234]|Bad Gateway|Gateway Time-?out|did not answer within|timed? ?out|Something went wrong while executing your query/i.test(String(error));
}

export function validCursor(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.length > 0 && value.length <= 500);
}

/** One page of closed and/or merged pull requests, newest first. */
export async function listPage(dir: string, { remote = null, states = PAGE_STATES, first = 10, after = null }: { remote?: string | null; states?: unknown; first?: unknown; after?: unknown } = {}) {
  const wanted = Array.isArray(states) ? [...new Set((states as unknown[]).map(s => String(s).toUpperCase()))] : [];
  if (!wanted.length || !wanted.every(s => PAGE_STATES.includes(s))) return { error: 'Only closed and merged pull requests come in pages', code: 'bad-request' };
  const size = Number(first);
  if (!Number.isInteger(size) || size < 1 || size > MAX_PAGE_SIZE) return { error: 'A page holds 1 to 100 pull requests', code: 'bad-request' };
  if (!validCursor(after)) return { error: 'Not a page cursor', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const answer = await graphql<{ repository: RepositoryNode }>(target, LIST_QUERY, {
    owner: target.owner, repo: target.repo, states: wanted, first: size, after: after || null,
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

const FILE_STATUS: Record<string, string> = { added: 'added', removed: 'deleted', modified: 'modified', renamed: 'renamed', copied: 'added', changed: 'modified', unchanged: 'modified' };

export function validNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 1e9 ? n : null;
}

/** A pull request's changed files, each with its patch (null for binary files and very large diffs). */
export async function files(dir: string, { remote = null, number }: { remote?: string | null; number?: unknown } = {}) {
  const n = validNumber(number);
  if (!n) return { error: 'Not a pull request number', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  let result: GhResult;
  try {
    result = await runGh([
      'api', '--hostname', target.host, '--paginate',
      `repos/${target.owner}/${target.repo}/pulls/${n}/files?per_page=100`,
      '--jq', '.[] | {filename, previous_filename, status, additions, deletions, patch}',
    ], { timeoutMs: FILES_TIMEOUT_MS });
  } catch (err) {
    return thrownFailure(err);
  }
  if (result.code !== 0) return ghFailure(result, target);
  return { ok: true, number: n, ...parseFileLines(result.stdout) };
}

/**
 * The files of a REST answer, one JSON object per line ({filename,
 * previous_filename, status, additions, deletions, patch}), in History's shape.
 * The patches stop at MAX_PATCH_BYTES all together, the files at MAX_FILES.
 */
export function parseFileLines(stdout: unknown): { files: PullRequestFile[]; truncated: boolean } {
  const list: PullRequestFile[] = [];
  let patchBytes = 0;
  let truncated = false;
  for (const line of String(stdout || '').split('\n')) {
    if (!line.trim()) continue;
    if (list.length >= MAX_FILES) { truncated = true; break; }
    let entry: { filename?: unknown; previous_filename?: unknown; status?: unknown; additions?: number; deletions?: number; patch?: unknown } | null;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || typeof entry.filename !== 'string') continue;
    let patch = typeof entry.patch === 'string' ? entry.patch : null;
    let tooLarge = false;
    if (patch !== null) {
      patchBytes += Buffer.byteLength(patch);
      if (patchBytes > MAX_PATCH_BYTES) { patch = null; tooLarge = true; }
    }
    list.push({
      path: entry.filename,
      oldPath: typeof entry.previous_filename === 'string' ? entry.previous_filename : null,
      status: FILE_STATUS[entry.status as string] || 'modified',
      insertions: entry.additions || 0,
      deletions: entry.deletions || 0,
      patch,
      tooLarge,
    });
  }
  return { files: list, truncated };
}

// --- Actions ---

/** gh's arguments for an action, or { error } when anything in it is not allowed. */
export function actionArgs(target: ParsedRemote, { number, action, method, deleteBranch, headOid }: ActionParams = {}): ActionArgs {
  const n = validNumber(number);
  if (!n) return { error: 'Not a pull request number' };
  if (!ACTIONS.includes(action as string)) return { error: `Unknown pull request action: ${action}` };
  const repo = ['-R', repoArg(target)];
  if (action === 'draft') return { args: ['pr', 'ready', String(n), ...repo, '--undo'] };
  if (action === 'ready') return { args: ['pr', 'ready', String(n), ...repo] };
  if (action === 'close') return { args: ['pr', 'close', String(n), ...repo] };
  if (action === 'reopen') return { args: ['pr', 'reopen', String(n), ...repo] };
  if (!MERGE_METHODS.includes(method as string)) return { error: `Unknown merge method: ${method}` };
  if (headOid != null && !/^[0-9a-f]{40}$/.test(String(headOid))) return { error: 'Not a commit hash' };
  const args: string[] = ['pr', 'merge', String(n), ...repo, `--${method}`];
  if (deleteBranch === true) args.push('--delete-branch');
  if (headOid) args.push('--match-head-commit', String(headOid));
  return { args };
}

function doneMessage(action: unknown, n: number | null, ghText: string): string {
  // Without a terminal gh says little; when it does say something worth
  // reading (a merge queue, auto-merge) that is what the user sees.
  if (/queue|auto-merge|automatically/i.test(ghText)) return ghText;
  if (action === 'merge') return `Merged pull request #${n}.`;
  if (action === 'draft') return `Pull request #${n} is a draft now.`;
  if (action === 'ready') return `Pull request #${n} is ready for review.`;
  if (action === 'reopen') return `Reopened pull request #${n}.`;
  return `Closed pull request #${n}.`;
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
