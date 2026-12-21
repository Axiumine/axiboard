// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// github.ts — what the software factory asks of GitHub, through gh: the labeled
// issues it works from (with the author's association to the repository), who put
// the label on, whether that person can write, the comments it posts, the checks
// of the base branch, and the pull request it opens, finds again, readies,
// rebases, merges and closes.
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
//
// `gh issue` cannot say who the author is to the repository, so the issue list and
// the author's association (OWNER, MEMBER, COLLABORATOR, CONTRIBUTOR, NONE...) come
// from the REST API, whose `author_association` carries it.
//
// What an issue's text was when the label went on: GitHub gives no history of the body, so the issue says only
// when it was last edited. `issue` reads that with GraphQL (`lastEditedAt` of the body and of every comment, which
// REST and `gh issue view` do not give; `updated_at` is no use, a label or a comment moves it too), and `labelActor`
// gives the time of the label and of the last rename of the issue (a title is written by anyone as well).
//
// `baseProtection` is true only when the branch requires pull requests: a classic
// protection with `required_pull_request_reviews`, or a ruleset with a `pull_request`
// rule. A protection that only requires status checks, or blocks deletion, is not
// enough for the factory to merge alone: that is false, as is a 404.

import { fieldsOf, isList } from '../../common/unknown-values';
import { bool, num, str } from '../gql-read';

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
  /** The owner of the repository. */
  owner: string;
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
// At most 200 characters between `https://` and `/pull/`: a lazy `\S+?` from every `https://` runs to the end of a long answer each time.
const PR_URL = /https?:\/\/\S{1,200}?\/pull\/(\d+)/;
const WRITE_ROLES = ['admin', 'maintain', 'write'];
const REPO_WRITE_ROLES = ['ADMIN', 'MAINTAIN', 'WRITE'];
/** The edit time of a comment that GitHub did not list: later than any label. */
const UNKNOWN_EDIT = '9999-12-31T23:59:59Z';
const PR_FIELDS = 'number,url,state,isDraft,headRefOid,baseRefName,mergeable,mergeCommit';

function target(repo: string): Target {
  const parts = repo.split('/');
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => NAME.test(p) && p !== '.' && p !== '..')) throw new Error(`Not a repository: "${repo}" (use owner/repo or host/owner/repo).`);
  const host = parts.length === 3 ? parts[0] : undefined;
  return { repo, owner: String(parts.at(-2)), apiBase: `repos/${parts.slice(-2).join('/')}`, hostArgs: host === undefined ? [] : ['--hostname', host] };
}

function number(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`Not an issue or pull request number: ${String(n)}.`);
  return String(n);
}

function branchName(branch: string): string {
  if (!branch || branch.startsWith('-') || /[\s\p{Cc}]/u.test(branch)) throw new Error(`Not a branch name: "${branch}".`);
  return branch;
}

function branchPath(branch: string): string {
  return branchName(branch).split('/').map(encodeURIComponent).join('/');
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

/** The fields of something that has to be in gh's answer: null or nothing there is an error, not an empty one. */
function fields(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) throw new TypeError('gh left out a part of its answer.');
  return fieldsOf(value);
}

/** Something that has to be a list in gh's answer. */
function list(value: unknown): unknown[] {
  if (!isList(value)) throw new TypeError('gh gave no list where one was asked for.');
  return value;
}

function login(user: unknown): string {
  return str(fieldsOf(user).login);
}

/** The REST issue list also holds pull requests: those carry a `pull_request` key. */
function issueRow(r: Record<string, unknown>) {
  return { number: num(r.number), title: str(r.title), body: str(r.body), url: str(r.html_url), author: login(r.user), authorAssociation: str(r.author_association), createdAt: str(r.created_at) };
}

async function listLabeledIssues(run: RunGh, repo: string, label: string) {
  const t = target(repo);
  const query = `labels=${encodeURIComponent(label)}&state=open&per_page=100`;
  const rows = list(parse(await ok(run, ['api', `${t.apiBase}/issues?${query}`, ...t.hostArgs]), 'the issue list')).map(fields);
  return rows.filter((r) => r.pull_request === undefined).map(issueRow);
}

const EDITS_QUERY = `query($owner:String!,$name:String!,$number:Int!,$endCursor:String){repository(owner:$owner,name:$name){issue(number:$number){lastEditedAt comments(first:100,after:$endCursor){nodes{id lastEditedAt} pageInfo{hasNextPage endCursor}}}}}`;

/** An edit time as GitHub gave it (null: never edited); undefined when it gave none. */
const editTime = (value: unknown): string | null | undefined => (typeof value === 'string' || value === null ? value : undefined);

/** When the body of the issue and each of its comments was last edited (null: never), by GraphQL. */
async function issueEdits(run: RunGh, t: Target, n: number): Promise<{ bodyEditedAt: string | null; commentEdits: Map<string, string | null | undefined> }> {
  const [, owner, name] = t.apiBase.split('/');
  const args = ['api', 'graphql', '--paginate', '--slurp', ...t.hostArgs, '-f', `query=${EDITS_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${number(n)}`];
  const pages = list(parse(await ok(run, args), 'the issue edits')).map((page) => fields(fields(fields(fields(page).data).repository).issue));
  const nodes = pages.flatMap((found) => list(fields(found.comments).nodes).map(fields));
  const edits = new Map(nodes.map((c): [string, string | null | undefined] => [str(c.id), editTime(c.lastEditedAt)]));
  const edited = pages.map((found) => found.lastEditedAt).find((at) => at !== null);
  return { bodyEditedAt: typeof edited === 'string' ? edited : null, commentEdits: edits };
}

async function issue(run: RunGh, repo: string, n: number) {
  const t = target(repo);
  const view = ['issue', 'view', number(n), '-R', t.repo, '--json', 'number,title,body,url,author,state,comments'];
  const [viewed, rest, edits] = await Promise.all([ok(run, view), ok(run, ['api', `${t.apiBase}/issues/${number(n)}`, ...t.hostArgs]), issueEdits(run, t, n)]);
  const r = fields(parse(viewed, 'the issue'));
  const association = str(fields(parse(rest, 'the issue')).author_association);
  // A comment the edits do not list (one more page than GitHub gave) counts as edited just now: it is not trusted.
  const comments = list(r.comments).map(fields).map((c) => {
    const edited = edits.commentEdits.get(str(c.id));
    return { author: login(c.author), body: str(c.body), createdAt: str(c.createdAt), authorAssociation: str(c.authorAssociation), editedAt: edited === undefined ? UNKNOWN_EDIT : edited };
  });
  return { number: num(r.number), title: str(r.title), body: str(r.body), url: str(r.url), author: login(r.author), authorAssociation: association, state: str(r.state), bodyEditedAt: edits.bodyEditedAt, comments };
}

/** The comments on an issue, oldest first, with who wrote them and when. */
async function issueComments(run: RunGh, repo: string, n: number) {
  const t = target(repo);
  const args = ['api', `${t.apiBase}/issues/${number(n)}/comments?per_page=100`, '--paginate', '--slurp', ...t.hostArgs];
  const comments = list(parse(await ok(run, args), 'the issue comments')).flat().map(fields);
  return comments.map((c) => ({ author: login(c.user), body: str(c.body), createdAt: str(c.created_at) }));
}

/** Who put `label` on the issue last, from its timeline, and when (with the time of the last rename of the issue, null when none); null when nobody did. */
async function labelActor(run: RunGh, repo: string, n: number, label: string) {
  const t = target(repo);
  const args = ['api', `${t.apiBase}/issues/${number(n)}/timeline`, '--paginate', '--slurp', ...t.hostArgs];
  const events = list(parse(await ok(run, args), 'the issue timeline')).flat().map(fields);
  const last = events.filter((e) => e.event === 'labeled' && fieldsOf(e.label).name === label).at(-1);
  if (!last) return null;
  const actor = fieldsOf(last.actor);
  const renamed = events.filter((e) => e.event === 'renamed').at(-1)?.created_at;
  const renamedAt = typeof renamed === 'string' ? renamed : null;
  // A deleted account has no actor: nobody can be trusted for that label.
  return last.actor ? { login: str(actor.login), type: str(actor.type), at: str(last.created_at), renamedAt } : null;
}

/** Whether `user` may write to the repository; any gh failure (a 404 for a stranger) is false. */
async function canWrite(run: RunGh, repo: string, user: string): Promise<boolean> {
  const t = target(repo);
  if (!LOGIN.test(user)) return false;
  const out = await exec(run, ['api', `${t.apiBase}/collaborators/${encodeURIComponent(user)}/permission`, ...t.hostArgs]);
  if (out.code !== 0) return false;
  return WRITE_ROLES.includes(String(fields(parse(out.stdout, 'the permission')).permission));
}

async function commentIssue(run: RunGh, repo: string, n: number, body: string): Promise<void> {
  await ok(run, ['issue', 'comment', number(n), '-R', target(repo).repo, '--body-file', '-'], { input: body });
}

async function createDraftPr(run: RunGh, repo: string, params: DraftPrParams) {
  const args = ['pr', 'create', '-R', target(repo).repo, '--draft', '--base', params.base, '--head', params.head, '--title', params.title, '--body-file', '-'];
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed pattern that looks at most 200 characters past each https://, so no part of it runs to the end of the answer
  const stdout = await ok(run, args, { input: params.body, timeoutMs: WRITE_MS });
  const found = PR_URL.exec(stdout);
  if (!found) throw new Error(`gh pr create printed no pull request URL: ${stdout.trim()}`);
  return { number: Number(found[1]), url: found[0] };
}

/**
 * The open pull request whose head is `head` (a branch name) in the repository itself, or null: a crash between creating
 * and saving it must not create it twice. `--head` matches the branch name on a fork too, and a stranger can guess
 * `job/<seq>-<slug>`, so a pull request from another owner's repository is never ours.
 */
async function findOpenPr(run: RunGh, repo: string, head: string): Promise<{ number: number; url: string } | null> {
  const t = target(repo);
  const owner = t.owner.toLowerCase();
  const args = ['pr', 'list', '-R', t.repo, '--head', branchName(head), '--state', 'open', '--json', 'number,url,headRepositoryOwner', '--limit', '100'];
  const rows = list(parse(await ok(run, args), 'the pull request list')).map(fields);
  const found = rows.find((row) => login(row.headRepositoryOwner).toLowerCase() === owner);
  return found ? { number: num(found.number), url: str(found.url) } : null;
}

/** The commit GitHub made of a merged pull request (`{ oid }`), or null while there is none or when it is not a commit id. */
function mergeCommitOf(value: unknown): string | null {
  const oid = fieldsOf(value).oid;
  return typeof oid === 'string' && OID.test(oid) ? oid : null;
}

async function prView(run: RunGh, repo: string, n: number) {
  const r = fields(parse(await ok(run, ['pr', 'view', number(n), '-R', target(repo).repo, '--json', PR_FIELDS]), 'the pull request'));
  return { number: num(r.number), url: str(r.url), state: str(r.state), isDraft: bool(r.isDraft), headRefOid: str(r.headRefOid), baseRefName: str(r.baseRefName), mergeable: str(r.mergeable), mergeCommit: mergeCommitOf(r.mergeCommit) };
}

async function markReady(run: RunGh, repo: string, n: number): Promise<void> {
  await ok(run, ['pr', 'ready', number(n), '-R', target(repo).repo]);
}

async function closePr(run: RunGh, repo: string, n: number): Promise<void> {
  await ok(run, ['pr', 'close', number(n), '-R', target(repo).repo]);
}

async function editBase(run: RunGh, repo: string, n: number, base: string): Promise<void> {
  await ok(run, ['pr', 'edit', number(n), '-R', target(repo).repo, '--base', base]);
}

async function mergePr(run: RunGh, repo: string, n: number, headOid: string): Promise<void> {
  if (!OID.test(headOid)) throw new Error(`Not a commit id (40 hex characters): "${headOid}".`);
  await ok(run, ['pr', 'merge', number(n), '-R', target(repo).repo, '--merge', '--match-head-commit', headOid], { timeoutMs: WRITE_MS });
}

/**
 * GitHub's answer to the protection and rules endpoints of a private repository on a free plan: HTTP 403 "Upgrade to GitHub
 * Pro or make this repository public to enable this feature". Any other 403 (a token without the right) is an error.
 */
function planLimit(out: GhOutput): boolean {
  return /\b403\b/.test(out.stderr) && /Upgrade to GitHub|make this repository public/i.test(out.stderr);
}

/** What `apiOrNull` gives for the plan limit: this branch cannot be protected at all. */
const PLAN_LIMIT = Symbol('plan limit');

/** A gh api answer that may be a 404 or the plan limit: its JSON, or null for the 404, or PLAN_LIMIT, or an error. */
async function apiOrNull(run: RunGh, args: string[], what: string): Promise<unknown> {
  const out = await exec(run, args);
  if (out.code === 0) return parse(out.stdout, what);
  if (notFound(out)) return null;
  if (planLimit(out)) return PLAN_LIMIT;
  throw failure(args, out);
}

/**
 * True when the branch requires pull requests (classic protection or a ruleset); false for a 404, or any other protection;
 * null when GitHub says the plan has no protection for this repository (a private one on a free plan): the branch cannot
 * be protected, so it counts as unprotected, and the preflight says why.
 */
async function baseProtection(run: RunGh, repo: string, branch: string): Promise<boolean | null> {
  const t = target(repo);
  const path = `${t.apiBase}/branches/${branchPath(branch)}`;
  const protection = await apiOrNull(run, ['api', `${path}/protection`, ...t.hostArgs], 'the branch protection');
  if (fieldsOf(protection).required_pull_request_reviews) return true;
  const rules = await apiOrNull(run, ['api', `${t.apiBase}/rules/branches/${branchPath(branch)}`, ...t.hostArgs], 'the branch rules');
  if (isList(rules) && rules.some((r) => fields(r).type === 'pull_request')) return true;
  return protection === PLAN_LIMIT || rules === PLAN_LIMIT ? null : false;
}

/** The names of the check runs of the latest commit of `branch` that ended in failure. */
async function failingChecks(run: RunGh, repo: string, branch: string): Promise<string[]> {
  const t = target(repo);
  const args = ['api', `${t.apiBase}/commits/${branchPath(branch)}/check-runs?per_page=100`, ...t.hostArgs];
  const runs = list(fields(parse(await ok(run, args), 'the check runs')).check_runs ?? []).map(fields);
  return runs.filter((r) => r.conclusion === 'failure').map((r) => String(r.name));
}

async function repoMeta(run: RunGh, repo: string) {
  const args = ['repo', 'view', target(repo).repo, '--json', 'nameWithOwner,mergeCommitAllowed,viewerPermission'];
  const r = fields(parse(await ok(run, args), 'the repository'));
  return { nameWithOwner: str(r.nameWithOwner), mergeCommitAllowed: bool(r.mergeCommitAllowed), canWrite: REPO_WRITE_ROLES.includes(String(r.viewerPermission)) };
}

export function createGithub(run: RunGh) {
  return {
    listLabeledIssues: (repo: string, label: string) => listLabeledIssues(run, repo, label),
    issue: (repo: string, n: number) => issue(run, repo, n),
    issueComments: (repo: string, n: number) => issueComments(run, repo, n),
    labelActor: (repo: string, n: number, label: string) => labelActor(run, repo, n, label),
    canWrite: (repo: string, user: string) => canWrite(run, repo, user),
    commentIssue: (repo: string, n: number, body: string) => commentIssue(run, repo, n, body),
    createDraftPr: (repo: string, params: DraftPrParams) => createDraftPr(run, repo, params),
    findOpenPr: (repo: string, head: string) => findOpenPr(run, repo, head),
    closePr: (repo: string, n: number) => closePr(run, repo, n),
    prView: (repo: string, n: number) => prView(run, repo, n),
    markReady: (repo: string, n: number) => markReady(run, repo, n),
    editBase: (repo: string, n: number, base: string) => editBase(run, repo, n, base),
    mergePr: (repo: string, n: number, headOid: string) => mergePr(run, repo, n, headOid),
    baseProtection: (repo: string, branch: string) => baseProtection(run, repo, branch),
    failingChecks: (repo: string, branch: string) => failingChecks(run, repo, branch),
    repoMeta: (repo: string) => repoMeta(run, repo),
  };
}
