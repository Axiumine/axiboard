// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// github.ts — what the software factory asks of GitHub, through gh: the labeled
// issues it works from, who put the label on, whether that person can write,
// the comments it posts, and the draft pull request it opens, readies, rebases
// and merges.
//
// `createGithub(run)` takes the gh runner of pull-requests.ts (`run(args, opts)`).
// gh runs in a temporary folder, so every call names the repository itself:
// `-R <repo>` for `gh issue`, `gh pr` and `gh repo`, the full `repos/owner/repo/...`
// path for `gh api` (with `--hostname` when the repository names a host).
// `repo` is `owner/repo` or `host/owner/repo`.
//
// Failure convention: every function throws an Error whose message holds the gh
// command (its first two words) and gh's own stderr. Nothing returns an error
// value; the only quiet answers are the ones the question allows: `labelActor`
// is null when nobody labeled the issue, `canWrite` and `baseProtection` are
// false on a 404.
//
// Texts (bodies, titles, labels, branch names) are single argv elements or go on
// stdin (`--body-file -`); nothing passes through a shell.

/** What a gh run gives back whatever the exit code. */
interface GhOutput {
  stdout: string;
  stderr: string;
  code: number | null;
}

/** The gh runner of pull-requests.ts. */
type RunGh = (args: string[], opts?: { input?: string | null; timeoutMs?: number; env?: Record<string, string> }) => Promise<GhOutput>;

interface DraftPrParams {
  base: string;
  head: string;
  title: string;
  body: string;
}

interface Target {
  /** The repository as gh takes it after -R. */
  repo: string;
  /** `repos/owner/name`, the start of every gh api path. */
  apiBase: string;
  /** `--hostname host` for gh api, or nothing for github.com. */
  hostArgs: string[];
}

const READ_MS = 30_000;
const WRITE_MS = 120_000;
const NAME = /^[A-Za-z0-9._-]+$/;
const LOGIN = /^[A-Za-z0-9._[\]-]+$/;
const OID = /^[0-9a-f]{40}$/i;
const PR_URL = /https?:\/\/\S+?\/pull\/(\d+)/;
const WRITE_ROLES = ['admin', 'maintain', 'write'];
const REPO_WRITE_ROLES = ['ADMIN', 'MAINTAIN', 'WRITE'];
const ISSUE_FIELDS = 'number,title,body,url,author,labels,createdAt';
const PR_FIELDS = 'number,url,state,isDraft,headRefOid,baseRefName,mergeable';

function target(repo: string): Target {
  const parts = repo.split('/');
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => NAME.test(p) && p !== '.' && p !== '..')) throw new Error(`Not a repository: "${repo}" (use owner/repo or host/owner/repo).`);
  const host = parts.length === 3 ? parts[0] : undefined;
  return { repo, apiBase: `repos/${parts.slice(-2).join('/')}`, hostArgs: host === undefined ? [] : ['--hostname', host] };
}

function number(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`Not an issue or pull request number: ${String(n)}.`);
  return String(n);
}

function branchPath(branch: string): string {
  if (!branch || branch.startsWith('-') || /[\s\p{Cc}]/u.test(branch)) throw new Error(`Not a branch name: "${branch}".`);
  return branch.split('/').map(encodeURIComponent).join('/');
}

function failure(args: string[], out: GhOutput): Error {
  const detail = (out.stderr || out.stdout || '').trim() || `exit code ${String(out.code)}`;
  return new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${detail}`);
}

function notFound(out: GhOutput): boolean {
  return /\b404\b/.test(out.stderr);
}

async function exec(run: RunGh, args: string[], opts: { input?: string; timeoutMs?: number } = {}): Promise<GhOutput> {
  return run(args, { timeoutMs: READ_MS, ...opts });
}

/** Runs gh and gives its stdout; throws when gh fails. */
async function ok(run: RunGh, args: string[], opts: { input?: string; timeoutMs?: number } = {}): Promise<string> {
  const out = await exec(run, args, opts);
  if (out.code !== 0) throw failure(args, out);
  return out.stdout;
}

function parse(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`gh gave no valid JSON for ${what}.`);
  }
}

type Json = Record<string, unknown>;

function login(user: unknown): string {
  return (user as { login?: string } | null)?.login ?? '';
}

async function listLabeledIssues(run: RunGh, repo: string, label: string) {
  const args = ['issue', 'list', '-R', target(repo).repo, '--label', label, '--state', 'open', '--limit', '100', '--json', ISSUE_FIELDS];
  const rows = parse(await ok(run, args), 'the issue list') as Json[];
  return rows.map((r) => ({ number: r.number as number, title: r.title as string, body: r.body as string, url: r.url as string, author: login(r.author), createdAt: r.createdAt as string }));
}

async function issue(run: RunGh, repo: string, n: number) {
  const args = ['issue', 'view', number(n), '-R', target(repo).repo, '--json', 'number,title,body,url,author,state,comments'];
  const r = parse(await ok(run, args), 'the issue') as Json;
  const comments = (r.comments as Json[]).map((c) => ({ author: login(c.author), body: c.body as string, createdAt: c.createdAt as string, authorAssociation: c.authorAssociation as string }));
  return { number: r.number as number, title: r.title as string, body: r.body as string, url: r.url as string, author: login(r.author), state: r.state as string, comments };
}

/** Who put `label` on the issue last, from its timeline; null when nobody did. */
async function labelActor(run: RunGh, repo: string, n: number, label: string) {
  const t = target(repo);
  const args = ['api', `${t.apiBase}/issues/${number(n)}/timeline`, '--paginate', '--slurp', ...t.hostArgs];
  const pages = parse(await ok(run, args), 'the issue timeline') as Json[][];
  const events = pages.flat().filter((e) => e.event === 'labeled' && (e.label as { name?: string } | undefined)?.name === label);
  const last = events.at(-1);
  if (!last) return null;
  const actor = last.actor as { login: string; type: string };
  return { login: actor.login, type: actor.type };
}

/** Whether `user` may write to the repository; any gh failure (a 404 for a stranger) is false. */
async function canWrite(run: RunGh, repo: string, user: string): Promise<boolean> {
  const t = target(repo);
  if (!LOGIN.test(user)) return false;
  const out = await exec(run, ['api', `${t.apiBase}/collaborators/${encodeURIComponent(user)}/permission`, ...t.hostArgs]);
  if (out.code !== 0) return false;
  return WRITE_ROLES.includes(String((parse(out.stdout, 'the permission') as Json).permission));
}

async function commentIssue(run: RunGh, repo: string, n: number, body: string): Promise<void> {
  await ok(run, ['issue', 'comment', number(n), '-R', target(repo).repo, '--body-file', '-'], { input: body });
}

async function createDraftPr(run: RunGh, repo: string, params: DraftPrParams) {
  const args = ['pr', 'create', '-R', target(repo).repo, '--draft', '--base', params.base, '--head', params.head, '--title', params.title, '--body-file', '-'];
  const stdout = await ok(run, args, { input: params.body, timeoutMs: WRITE_MS });
  const found = PR_URL.exec(stdout);
  if (!found) throw new Error(`gh pr create printed no pull request URL: ${stdout.trim()}`);
  return { number: Number(found[1]), url: found[0] };
}

async function prView(run: RunGh, repo: string, n: number) {
  const r = parse(await ok(run, ['pr', 'view', number(n), '-R', target(repo).repo, '--json', PR_FIELDS]), 'the pull request') as Json;
  return { number: r.number as number, url: r.url as string, state: r.state as string, isDraft: r.isDraft as boolean, headRefOid: r.headRefOid as string, baseRefName: r.baseRefName as string, mergeable: r.mergeable as string };
}

async function markReady(run: RunGh, repo: string, n: number): Promise<void> {
  await ok(run, ['pr', 'ready', number(n), '-R', target(repo).repo]);
}

async function editBase(run: RunGh, repo: string, n: number, base: string): Promise<void> {
  await ok(run, ['pr', 'edit', number(n), '-R', target(repo).repo, '--base', base]);
}

async function mergePr(run: RunGh, repo: string, n: number, headOid: string): Promise<void> {
  if (!OID.test(headOid)) throw new Error(`Not a commit id (40 hex characters): "${headOid}".`);
  await ok(run, ['pr', 'merge', number(n), '-R', target(repo).repo, '--merge', '--match-head-commit', headOid], { timeoutMs: WRITE_MS });
}

/** A gh api answer that may be a 404: its JSON, or null for the 404, or an error. */
async function apiOrNull(run: RunGh, args: string[], what: string): Promise<unknown> {
  const out = await exec(run, args);
  if (out.code === 0) return parse(out.stdout, what);
  if (notFound(out)) return null;
  throw failure(args, out);
}

/** True when the branch has protection or a ruleset with a pull-request rule; a 404 is false. */
async function baseProtection(run: RunGh, repo: string, branch: string): Promise<boolean> {
  const t = target(repo);
  const path = `${t.apiBase}/branches/${branchPath(branch)}`;
  const protection = await apiOrNull(run, ['api', `${path}/protection`, ...t.hostArgs], 'the branch protection');
  if (protection !== null && Object.keys(protection as Json).length > 0) return true;
  const rules = await apiOrNull(run, ['api', `${t.apiBase}/rules/branches/${branchPath(branch)}`, ...t.hostArgs], 'the branch rules');
  return Array.isArray(rules) && rules.some((r: Json) => r.type === 'pull_request');
}

async function repoMeta(run: RunGh, repo: string) {
  const args = ['repo', 'view', target(repo).repo, '--json', 'nameWithOwner,mergeCommitAllowed,viewerPermission'];
  const r = parse(await ok(run, args), 'the repository') as Json;
  return { nameWithOwner: r.nameWithOwner as string, mergeCommitAllowed: r.mergeCommitAllowed as boolean, canWrite: REPO_WRITE_ROLES.includes(String(r.viewerPermission)) };
}

export function createGithub(run: RunGh) {
  return {
    listLabeledIssues: (repo: string, label: string) => listLabeledIssues(run, repo, label),
    issue: (repo: string, n: number) => issue(run, repo, n),
    labelActor: (repo: string, n: number, label: string) => labelActor(run, repo, n, label),
    canWrite: (repo: string, user: string) => canWrite(run, repo, user),
    commentIssue: (repo: string, n: number, body: string) => commentIssue(run, repo, n, body),
    createDraftPr: (repo: string, params: DraftPrParams) => createDraftPr(run, repo, params),
    prView: (repo: string, n: number) => prView(run, repo, n),
    markReady: (repo: string, n: number) => markReady(run, repo, n),
    editBase: (repo: string, n: number, base: string) => editBase(run, repo, n, base),
    mergePr: (repo: string, n: number, headOid: string) => mergePr(run, repo, n, headOid),
    baseProtection: (repo: string, branch: string) => baseProtection(run, repo, branch),
    repoMeta: (repo: string) => repoMeta(run, repo),
  };
}
