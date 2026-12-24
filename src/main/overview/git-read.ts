// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the sources of the Overview ask git: on this computer alone, never a fetch; without a lock, so that the user's own
// commands find none; with a limit of time and of room for the answer. What fails is an error: the helpers of git.ts that
// take a failure for an empty list are not for here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { codeOf } from '../../common/unknown-values';
import { readStatusList, runEachRecord, runRaw } from '../git-exec';
import { statusOf, type PorcelainChange } from '../git-parse';
import { worktreeList } from '../git';
import { SourceError } from './reading';
import type { GitWorktree } from '../worktrees';
import { GIT_MISSING } from './repos';
import type { TimeLimit } from './time-limit';

/** Less than a repository has in all (repo-parts.ts): the process is ended too, and not only waited for no more. */
const READ_MS = 15_000;

/** What git may do in the time of the repository. */
export type Within = TimeLimit['within'];

/** The branches of here and of the remotes, the tags and what is checked out, as the History shows them; nothing in a repository without commits. */
export const EVERY_BRANCH = ['--ignore-missing', '--branches', '--remotes', '--tags', 'HEAD'] as const;

/** git and the folder it starts in are missing with the same code. */
function told(error: unknown, dir: string): unknown {
  if (codeOf(error) !== 'ENOENT') return error;
  return new SourceError(fs.existsSync(dir) ? GIT_MISSING : `The folder ${path.basename(dir)} is not there.`);
}

export async function readGit(dir: string, args: readonly string[], options: { maxBuffer?: number; readTimeoutMs?: number } = {}): Promise<string> {
  try {
    return await runRaw(['--no-optional-locks', ...args], dir, { readTimeoutMs: READ_MS, ...options });
  } catch (error) {
    throw told(error, dir);
  }
}

/** Each record of a list too long to be held, as it comes. */
export async function readEach(dir: string, args: readonly string[], each: (record: string) => void): Promise<void> {
  try {
    await runEachRecord(['--no-optional-locks', ...args], dir, each, READ_MS);
  } catch (error) {
    throw told(error, dir);
  }
}

/** The worktrees of the repository `dir` is in, the main one first. */
export async function readWorktrees(dir: string): Promise<GitWorktree[]> {
  try {
    return await worktreeList(dir);
  } catch (error) {
    throw told(error, dir);
  }
}

/**
 * Runs `work` with an environment for the commands that write objects to compare two trees (`merge-tree`): they go to a
 * folder of their own, which is deleted after. A repository looked at every few minutes would fill up with them. Nothing is
 * fetched for it: in a partial clone git would get what is missing from the remote each time, and it would go with the folder.
 */
export async function withScratchObjects<T>(dir: string, work: (env: NodeJS.ProcessEnv) => Promise<T>): Promise<T> {
  const objects = path.resolve(dir, (await readGit(dir, ['rev-parse', '--git-path', 'objects'])).trimEnd());
  const scratch = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'axiboard-merged-'));
  try {
    // In quotes, a path may have the character that parts one from the next.
    return await work({ GIT_OBJECT_DIRECTORY: scratch, GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects), GIT_NO_LAZY_FETCH: '1' });
  } finally {
    await fs.promises.rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}

export interface CheckoutStatus {
  /** Null before the first commit. */
  head: string | null;
  /** Null while no branch is checked out. */
  branch: string | null;
  /** The numbers are null when the upstream is gone. */
  upstream: { name: string; ahead: number | null; behind: number | null } | null;
  changes: PorcelainChange[];
  /** Some folders of new files count as one. */
  isLeast: boolean;
}

/** How many fields come before the path in each kind of record. */
const FIELDS: ReadonlyMap<string, number> = new Map([['1', 8], ['2', 9], ['u', 10], ['?', 1]]);

/** What follows the first `count` spaces: a path may have spaces of its own. */
function pathAfter(record: string, count: number): string {
  let at = -1;
  for (let i = 0; i < count; i += 1) at = record.indexOf(' ', at + 1);
  return record.slice(at + 1);
}

function changeOf(record: string, oldPath: string | null): PorcelainChange | null {
  const kind = record.charAt(0);
  const fields = FIELDS.get(kind);
  if (fields === undefined) return null;
  const code = kind === '?' ? '??' : record.slice(2, 4).replaceAll('.', ' ');
  const [indexStatus, worktreeStatus] = [code.charAt(0), code.charAt(1)];
  return { path: pathAfter(record, fields), oldPath, code, status: statusOf(code), indexStatus, worktreeStatus, staged: indexStatus !== ' ' && indexStatus !== '?' };
}

/** `# branch.ab +2 -1`: it is left out when the upstream is gone. */
function countsOf(ab: string | undefined): { ahead: number | null; behind: number | null } {
  const [, ahead, behind] = /^\+(\d+) -(\d+)$/.exec(ab ?? '') ?? [];
  return ahead && behind ? { ahead: Number(ahead), behind: Number(behind) } : { ahead: null, behind: null };
}

const textOr = (text: string | undefined, none: string): string | null => (text === undefined || text === none ? null : text);

/** `git status --porcelain=v2 --branch -z`. */
export function parseStatus(text: string): Omit<CheckoutStatus, 'isLeast'> {
  const about = new Map<string, string>();
  const changes: PorcelainChange[] = [];
  const records = text.split('\0');
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i] ?? '';
    if (record.startsWith('# branch.')) {
      const [key = '', ...value] = record.slice('# branch.'.length).split(' ');
      about.set(key, value.join(' '));
      continue;
    }
    // The old path of a rename is a record of its own, after it.
    const change = changeOf(record, record.startsWith('2 ') ? records[++i] ?? null : null);
    if (change) changes.push(change);
  }
  const upstream = about.get('upstream');
  return {
    head: textOr(about.get('oid'), '(initial)'),
    branch: textOr(about.get('head'), '(detached)'),
    upstream: upstream === undefined ? null : { name: upstream, ...countsOf(about.get('ab')) },
    changes,
  };
}

/** The branch of a checkout and its changed files, in one command. `newFiles`: `each` lists every new file, `folders` a new folder as one. */
export async function readCheckout(dir: string, newFiles: 'each' | 'folders', within: Within): Promise<CheckoutStatus> {
  const args = ['status', '--porcelain=v2', '--branch', '-z', `--untracked-files=${newFiles === 'each' ? 'all' : 'normal'}`];
  const { text, whole } = await readStatusList((command, cwd, options) => within(() => readGit(cwd, command, options)), args, dir);
  return { ...parseStatus(text), isLeast: !whole };
}
