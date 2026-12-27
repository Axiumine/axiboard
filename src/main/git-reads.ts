// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reads of the Git Graph and of who a repository is: commits with their parents, refs, stashes, remotes,
// configuration, a file at a revision.
//
// Everything below is read-only (git-actions.js is where mutation lives).
// Every call adds --no-optional-locks (never contend with a write in
// flight elsewhere) and, for anything that formats human-readable output,
// --no-color/--no-show-signature, so a user's own color.ui=always or a
// slow/missing gpg can never leak into text this code goes on to parse.
// Multi-field
// records use NUL between fields and, for git-log output, \x1e between
// records, the same convention parseCommits() (git-history.ts) uses.

import path from 'path';
import { run, runRaw } from './git-exec';
import { runOr, safeRelativePath, trimNewlines } from './git-common';
import { fieldsOf } from '../common/unknown-values';

export async function tagExists(repo: string, name: string): Promise<boolean> {
  try {
    await run(['--no-optional-locks', 'rev-parse', '--verify', '--quiet', `refs/tags/${name}`], repo);
    return true;
  } catch {
    return false;
  }
}

/** Normalize a path for use inside a git argv element (git wants '/' even on Windows). */
export function toGitPath(relPath: string): string {
  return relPath.split(path.sep).join('/').split('\\').join('/');
}

// Node's execFile refuses any argv string containing an actual NUL byte
// ("must be a string without null bytes") — so the *format strings* below
// use git's own textual escape for one (`%x00` for git-log/stash-list's
// pretty-format engine, `%00` for for-each-ref's own, different, format
// language), and only the *parsed output* (which genuinely does contain
// raw NUL/RS bytes, written by git itself, safe for Node to read back) is
// split on the real characters.
const GG_FIELD_SEP = '\x00';
const GG_RECORD_SEP = '\x1e';
const LOG_FIELD_ESCAPE = '%x00';
const LOG_RECORD_ESCAPE = '%x1e';
const FOR_EACH_REF_FIELD_ESCAPE = '%00';

const DATE_ORDER = '--date-order';
const LOG_ORDER_FLAGS: Record<string, string> = { date: DATE_ORDER, 'author-date': '--author-date-order', topo: '--topo-order' };

// A revspec entry starting with '-' is only ever accepted from this fixed
// list (or one of the prefixes below) — anything else risks being read as
// a flag rather than a ref/branch-glob, the same class of bug git-actions.js
// closes for mutating commands with assertSafePositionalArg.
const REVSPEC_FLAGS = new Set<string>(['--all', '--branches', '--tags', '--remotes', '--first-parent', '--reflog']);
const REVSPEC_FLAG_PREFIXES = ['--glob=', '--branches=', '--tags=', '--remotes=', '--exclude='];

function assertSafeRevspecEntry(entry: unknown): string {
  if (typeof entry !== 'string' || !entry || entry.includes('\0')) throw new Error('Invalid revision specifier');
  if (!entry.startsWith('-')) return entry;
  if (REVSPEC_FLAGS.has(entry) || REVSPEC_FLAG_PREFIXES.some((prefix) => entry.startsWith(prefix))) return entry;
  throw new Error(`Revision specifier '${entry}' is not on the allowed flag list`);
}

function logPrettyFormat(useMailmap: boolean): string {
  const an = useMailmap ? '%aN' : '%an';
  const ae = useMailmap ? '%aE' : '%ae';
  const cn = useMailmap ? '%cN' : '%cn';
  const ce = useMailmap ? '%cE' : '%ce';
  return ['%H', '%h', '%P', an, ae, '%aI', cn, ce, '%cI', '%s'].join(LOG_FIELD_ESCAPE) + LOG_RECORD_ESCAPE;
}

interface LogWithParents {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  commitDate: string;
  subject: string;
}

/** The fields of a commit's record: git writes every one the format names. */
function logFields(record: string) {
  const [hash = '', shortHash = '', parentField, authorName = '', authorEmail = '', authorDate = '', committerName = '', committerEmail = '', commitDate = '', subject] = record.split(GG_FIELD_SEP);
  return { hash, shortHash, parentField, authorName, authorEmail, authorDate, committerName, committerEmail, commitDate, subject };
}

function parseLogWithParents(output: unknown): LogWithParents[] {
  const given: unknown = output || '';
  return String(given)
    .split(GG_RECORD_SEP)
    .map(trimNewlines)
    .filter(Boolean)
    .map((record) => {
      const { hash, shortHash, parentField, authorName, authorEmail, authorDate, committerName, committerEmail, commitDate, subject } = logFields(record);
      return {
        hash,
        shortHash,
        parents: parentField ? parentField.split(' ').filter(Boolean) : [],
        authorName,
        authorEmail,
        authorDate,
        committerName,
        committerEmail,
        commitDate,
        subject: subject || '',
      };
    });
}

/**
 * Commit list with parent hashes, for graph layout. `order` selects
 * `--date-order` (default) / `--author-date-order` / `--topo-order`.
 * `revspec` is a ref/hash or array of them (default `['HEAD']`); a leading
 * '-' entry must be on the fixed allow-list above. `useMailmap` swaps the
 * author/committer placeholders for their mailmap-aware forms — %an/%ae
 * never consult .mailmap regardless, so this is a format-string choice, not
 * a flag. Degrades to `[]` on an unborn HEAD rather than throwing.
 */
interface LogOptions {
  revspec?: string | string[];
  order?: string;
  skip?: number;
  limit?: number;
  useMailmap?: boolean;
}

/** `flag=count` when the count is a number above zero. */
function addCount(args: string[], flag: string, count: unknown): void {
  if (Number(count) > 0) args.push(`${flag}=${Math.floor(Number(count))}`);
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function logWithParents(dir: string, { revspec, order = 'date', skip, limit, useMailmap = false }: LogOptions = {}): Promise<LogWithParents[]> {
  const orderFlag = LOG_ORDER_FLAGS[order] || DATE_ORDER;
  const revArgs = ([] as string[]).concat(revspec == null ? ['HEAD'] : revspec).map(assertSafeRevspecEntry);
  const args = ['--no-optional-locks', 'log', '--no-color', '--no-show-signature', orderFlag];
  addCount(args, '--skip', skip);
  addCount(args, '--max-count', limit);
  args.push(`--pretty=format:${logPrettyFormat(useMailmap)}`, ...revArgs);
  return parseLogWithParents(await runOr(args, dir, ''));
}

const FOR_EACH_REF_FORMAT = ['%(HEAD)', '%(refname)', '%(objectname)', '%(*objectname)', '%(objecttype)', '%(upstream)'].join(FOR_EACH_REF_FIELD_ESCAPE);

/**
 * Local branches, remote-tracking branches, and tags, via `for-each-ref`.
 * Each head carries `isHead` (this is "which head is HEAD" — an addition
 * beyond the plan's minimal {name,hash,upstream} so that fact isn't lost).
 * Degrades to empty arrays on a repo with no refs at all rather than throwing.
 */
interface RefHead {
  name: string;
  hash: string;
  isHead: boolean;
  upstream: string | null;
}
interface RefRemote {
  remote: string;
  name: string;
  hash: string;
}
interface RefTag {
  name: string;
  hash: string;
  annotated: boolean;
}

interface Refs {
  heads: RefHead[];
  remotes: RefRemote[];
  tags: RefTag[];
}
/** HEAD's mark, the ref's name, what it points at, what an annotated tag points at, its type and its upstream. */
type RefFields = [string, string, string, string, string, string];

function refFields(line: string): RefFields {
  const [head = '', refname = '', objectName = '', peeled = '', type = '', upstream = ''] = line.split(GG_FIELD_SEP);
  return [head, refname, objectName, peeled, type, upstream];
}

function headOf([headMarker, refname, objectName, , , upstream]: RefFields): RefHead {
  return {
    name: refname.slice('refs/heads/'.length),
    hash: objectName,
    isHead: headMarker === '*',
    upstream: upstream ? upstream.replace(/^refs\/remotes\//, '') : null,
  };
}

/** A remote-tracking branch, or null for the remote's own default-branch pointer, which is not a real branch. */
function remoteOf([, refname, objectName]: RefFields): RefRemote | null {
  const rest = refname.slice('refs/remotes/'.length);
  const slash = rest.indexOf('/');
  if (slash === -1) return null;
  const name = rest.slice(slash + 1);
  return name === 'HEAD' ? null : { remote: rest.slice(0, slash), name, hash: objectName };
}

function tagOf([, refname, objectName, peeledObjectName, objectType]: RefFields): RefTag {
  const annotated = objectType === 'tag';
  return { name: refname.slice('refs/tags/'.length), hash: annotated ? peeledObjectName || objectName : objectName, annotated };
}

function addRef(refs: Refs, fields: RefFields): void {
  const refname = fields[1];
  if (refname.startsWith('refs/heads/')) refs.heads.push(headOf(fields));
  else if (refname.startsWith('refs/remotes/')) {
    const remote = remoteOf(fields);
    if (remote) refs.remotes.push(remote);
  } else if (refname.startsWith('refs/tags/')) refs.tags.push(tagOf(fields));
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function forEachRef(dir: string): Promise<Refs> {
  const output = await runOr(['--no-optional-locks', 'for-each-ref', '--no-color', `--format=${FOR_EACH_REF_FORMAT}`, 'refs/heads', 'refs/remotes', 'refs/tags'], dir, '');
  const refs: Refs = { heads: [], remotes: [], tags: [] };
  for (const line of output.split('\n')) if (line) addRef(refs, refFields(line));
  return refs;
}

const STASH_FORMAT = ['%H', '%gd', '%gs', '%aI'].join(LOG_FIELD_ESCAPE);
const STASH_MESSAGE_BRANCH_RE = /^(?:WIP on|On) (.+):/;

/**
 * Stashes, each with `baseCommitHash` — the commit it was taken from,
 * resolved as `<stashHash>^1` (its own first parent) so a stash can be laid
 * into the graph as a pseudo-commit attached to that commit.
 */
interface StashEntry {
  hash: string;
  index: number | null;
  branch: string | null;
  message: string;
  date: string;
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function stashList(dir: string): Promise<(StashEntry & { baseCommitHash: string | null })[]> {
  const output = await runOr(['--no-optional-locks', 'stash', 'list', '--no-color', `--format=${STASH_FORMAT}`], dir, '');
  const entries = output
    .split('\n')
    .filter(Boolean)
    .map((line): StashEntry => {
      const [hash = '', gd, message, date = ''] = line.split(GG_FIELD_SEP);
      const indexMatch = /stash@\{(\d+)}/.exec(gd || '');
      const branchMatch = STASH_MESSAGE_BRANCH_RE.exec(message || '');
      return { hash, index: indexMatch ? Number(indexMatch[1]) : null, branch: branchMatch?.[1] ?? null, message: message || '', date };
    });
  const bases = await Promise.all(entries.map((entry) => runOr(['--no-optional-locks', 'rev-parse', `${entry.hash}^1`], dir, '')));
  return entries.map((entry, i) => ({ ...entry, baseCommitHash: bases[i]?.trim() || null }));
}

const REMOTE_V_LINE_RE = /^(\S+)\t(.+) \((fetch|push)\)$/;

/** Configured remotes, with distinct fetch/push URLs when they differ. */
interface Remote {
  name: string;
  url: string | null;
  pushUrl: string | null;
}

export async function remoteList(dir: string): Promise<Remote[]> {
  const output = await runOr(['--no-optional-locks', 'remote', '-v'], dir, '');
  const byName = new Map<string, Remote>();
  for (const line of output.split('\n')) {
    const match = REMOTE_V_LINE_RE.exec(line);
    if (!match) continue;
    const [, name = '', url = '', kind] = match;
    const entry: Remote = byName.get(name) || { name, url: null, pushUrl: null };
    if (kind === 'fetch') entry.url = url;
    else entry.pushUrl = url;
    byName.set(name, entry);
  }
  return [...byName.values()].map((entry) => ({ ...entry, pushUrl: entry.pushUrl || entry.url }));
}

/**
 * Effective config across all scopes with [include]/[includeIf] expanded, as {key, value} pairs.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function configListIncludes(dir: string): Promise<{ key: string; value: string }[]> {
  const output = await runOr(['--no-optional-locks', 'config', '--list', '--includes', '-z'], dir, '');
  return output
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const nl = entry.indexOf('\n');
      return nl === -1 ? { key: entry, value: '' } : { key: entry.slice(0, nl), value: entry.slice(nl + 1) };
    });
}

/**
 * File content at a revision (a blob, via `git show <rev>:<path>`), for the
 * diff viewer. `--no-textconv` so a repo's own .gitattributes filter can't
 * substitute different bytes than what's actually stored. `relPath` goes
 * through the same containment check as fileDiff(), then is normalized to
 * '/'-separated (git's pathspec syntax wants that even on Windows).
 */
export async function blobAtRevision(dir: string, rev: string, relPath: string): Promise<string> {
  if (typeof rev !== 'string' || !rev || rev.includes('\0') || rev.startsWith('-')) throw new Error('Invalid revision');
  const { relative } = safeRelativePath(dir, relPath);
  return runRaw(['--no-optional-locks', 'show', '--no-color', '--no-textconv', `${rev}:${toGitPath(relative)}`], dir);
}

/**
 * Whether dir is a shallow clone (`git clone --depth=N`).
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function isShallowRepo(dir: string): Promise<boolean> {
  return (await run(['--no-optional-locks', 'rev-parse', '--is-shallow-repository'], dir)) === 'true';
}

/** The repo's root commit hash(es) — a cheap repo-identity signal (a path can be reused by a
 * different repo across a worktree remove/add cycle). [] on an unborn HEAD, which has none;
 * any other failure rejects, for a git that cannot answer does not say the repo has no root. */
/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function rootCommitHashes(dir: string): Promise<string[]> {
  // An unborn HEAD is the one failure with exit code 1 and no words (--quiet).
  try {
    await run(['--no-optional-locks', 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], dir);
  } catch (err) {
    if (fieldsOf(err).code === 1) return [];
    throw err;
  }
  return (await runRaw(['--no-optional-locks', 'rev-list', '--max-parents=0', 'HEAD'], dir)).split(/\s+/).filter(Boolean);
}

/**
 * The repository's committer identity at the local (this repo only) and
 * global (this user, every repo) config scopes, read separately and never
 * merged — `--local`/`--global` each report exactly what's set at that one
 * scope, unlike a plain `git config user.name` (or configListIncludes()'s
 * effective, --includes-expanded view used elsewhere) which would silently
 * fall back through global/system config and hide whether a local override
 * even exists. A scope with nothing set reads back as null, not an error
 * (`git config --get` exits 1 for a missing key, which runOr's fallback
 * already treats as "no value").
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function userDetails(dir: string): Promise<{ local: { name: string | null; email: string | null }; global: { name: string | null; email: string | null } }> {
  const readOne = async (scope: 'local' | 'global', key: string): Promise<string | null> => {
    const value = await runOr(['--no-optional-locks', 'config', `--${scope}`, '--get', key], dir, '');
    const trimmed = value.trim();
    return trimmed || null;
  };
  const [localName, localEmail, globalName, globalEmail] = await Promise.all([readOne('local', 'user.name'), readOne('local', 'user.email'), readOne('global', 'user.name'), readOne('global', 'user.email')]);
  return {
    local: { name: localName, email: localEmail },
    global: { name: globalName, email: globalEmail },
  };
}
