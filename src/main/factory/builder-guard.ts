// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// builder-guard.ts: what the engine looks at, besides the pushes outside the job branch, after a build of the OpenCode builder,
// whose shell is held back by patterns on the text of its commands only (opencode-args.ts):
//   - the git config and the hooks of the repository, those of `core.hooksPath` included: the engine runs git in the worktree and
//     pushes from it afterwards, so whatever they name would run as the user. They are read as files, before any git command,
//     and only as far as that is safe: the builder may have put a pipe or an endless device there;
//   - the job's own branch on the remote, which only the engine pushes;
//   - a branch or a tag deleted on the remote, unless its commit is in the base branch (a merged pull request) or it is the
//     branch of another job (the factory removes those itself), or GitHub merged a pull request of it at that commit.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** What the guard asks of the git commands. */
interface GuardGit {
  remoteRefs: (repoDir: string) => Promise<Record<string, string>>;
  fetch: (repoDir: string, refs: string[]) => Promise<void>;
  isAncestor: (dir: string, a: string, b: string) => Promise<boolean>;
}

interface Watched {
  repoDir: string;
  worktree: string;
  /** The job's branch, and the branches of the project's other jobs. */
  branch: string;
  others: string[];
  baseBranch: string;
  baseRef: string;
  /** Whether GitHub merged a pull request of `branch` whose head was `oid` (a squash leaves no trace of it in the base). */
  mergedPr?: (branch: string, oid: string) => Promise<boolean>;
}

/** A header that is the whole of its line: git takes a second header, or a key, right after one. */
const STEADY_HEAD = /^\s*\[(branch|submodule) "(?:[^"\\]|\\.)*"]\s*$/i;
/** The keys git, `gh` and editors write by themselves in such a section; none of them is run. */
const STEADY_KEYS = new Map([
  ['branch', /^\s*(remote|merge|rebase|gh-merge-base|vscode-merge-base|github-pr-owner-number)\s*=[^[\\]*$/i],
  ['submodule', /^\s*(url|active)\s*=[^[\\]*$/i],
]);

/** A git config without the sections that git and the engine write by themselves while jobs run. */
function steady(config: string): string {
  // A line that goes on to the next one can make a header a part of a value: then nothing is left out.
  if (/\\\r?$/m.test(config)) return config;
  const sections: string[][] = [[]];
  for (const line of config.split('\n').filter((one) => one.trim() !== '')) {
    if (line.trimStart().startsWith('[')) sections.push([line]);
    else sections.at(-1)?.push(line);
  }
  return sections
    .filter((lines) => !written(lines))
    .map((lines) => lines.join('\n'))
    .join('\n');
}

/** Whether a section is one of those: a plain header of a branch or a submodule, and known keys only. */
function written([head = '', ...keys]: string[]): boolean {
  const known = STEADY_KEYS.get(STEADY_HEAD.exec(head)?.[1]?.toLowerCase() ?? '');
  return known !== undefined && keys.every((line) => known.test(line));
}

/** The most that is read of one file, and the most files of one hooks folder. */
const MAX_BYTES = 1024 * 1024;
const MAX_FILES = 200;

function contentOf(fd: number): string {
  const stat = fs.fstatSync(fd);
  if (!stat.isFile()) return `not a file: ${stat.mode}`;
  const buffer = Buffer.alloc(Math.min(stat.size, MAX_BYTES) + 1);
  const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
  // Longer than it says, or than what is read: told apart by its size and its time.
  return read > stat.size || stat.size > MAX_BYTES ? `not read: ${stat.size} ${stat.mtimeMs}` : buffer.toString('utf8', 0, read);
}

/** The text of a file, or what it is instead; '' when there is none. It never waits for a pipe and never reads a device. */
function textOf(file: string): string {
  let fd: number;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  } catch {
    return '';
  }
  try {
    return contentOf(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function namesIn(dir: string): string[] {
  try {
    return fs.readdirSync(dir).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** Where a link points, or ''. */
function linkOf(file: string): string {
  try {
    return fs.readlinkSync(file);
  } catch {
    return '';
  }
}

/** The names of a hooks folder, with what the first of them hold. */
function folderState(dir: string): unknown[] {
  return [
    dir,
    ...namesIn(dir).map((name, at) => {
      const file = path.join(dir, name);
      return at < MAX_FILES ? [name, linkOf(file), textOf(file)] : [name];
    }),
  ];
}

/** A header at the start of a line, with its section and its subsection. */
// eslint-disable-next-line security/detect-unsafe-regex -- each part of the header starts with its own character, so it cannot backtrack badly
const HEADER = /^\s*\[\s*([A-Za-z0-9.-]+)(\s+"(?:[^"\\]|\\.)*")?\s*]/;
/** The pieces of a value: quoted text, plain text, and the comment that ends it. */
const PIECE = /"((?:[^"\\]|\\.)*)"|([^"#;]+)|([#;].*)/g;

function valueOf(raw: string): string {
  let value = '';
  for (const [, quoted, plain, comment] of raw.trim().matchAll(PIECE)) {
    if (comment) break;
    value += [quoted, plain].join('');
  }
  return value.trim().replaceAll(/\\(.)/g, '$1');
}

/** The headers of a line, in order, and what is left of it. */
function headersOf(line: string, section: string): { section: string; rest: string } {
  const head = HEADER.exec(line);
  if (head === null) return { section, rest: line };
  const [whole, name = '', subsection] = head;
  return headersOf(line.slice(whole.length), subsection ? '' : name.toLowerCase());
}

/** Every `core.hooksPath` a config file gives. */
function hooksPathsIn(config: string): string[] {
  let section = '';
  const found: string[] = [];
  for (const line of config.replaceAll(/\\\r?\n/g, '').split('\n')) {
    const read = headersOf(line, section);
    section = read.section;
    const value = /^\s*hookspath\s*=(.*)$/i.exec(read.rest);
    if (section === 'core' && value) found.push(valueOf(value.slice(1).join('')));
  }
  return found;
}

/** The config files of the user, as git finds them. */
function globalConfigs(): string[] {
  const { GIT_CONFIG_GLOBAL: chosen, XDG_CONFIG_HOME: xdg } = process.env;
  if (chosen !== undefined) return [chosen];
  return [path.join(xdg || path.join(os.homedir(), '.config'), 'git', 'config'), path.join(os.homedir(), '.gitconfig')];
}

/** The folder a `core.hooksPath` names for this worktree, and with husky the one above it, whose scripts its hooks run. */
function hookFolders(worktree: string, value: string): string[] {
  if (value === '') return [];
  const dir = path.resolve(worktree, value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value);
  const husky = path.basename(dir) === '_' && path.basename(path.dirname(dir)) === '.husky';
  return husky ? [dir, path.dirname(dir)] : [dir];
}

/**
 * A hash of what git is told to run or read in a linked worktree: its `.git` file, the config files, the attributes, the hooks
 * of the repository and those of every `core.hooksPath`.
 */
function gitFingerprint(worktree: string): string {
  const link = textOf(path.join(worktree, '.git'));
  const own = path.resolve(worktree, link.replace(/^gitdir:/, '').trim());
  const common = path.resolve(own, textOf(path.join(own, 'commondir')).trim());
  const config = textOf(path.join(common, 'config'));
  const local = textOf(path.join(own, 'config.worktree'));
  const chosen = [config, local, ...globalConfigs().map(textOf)].flatMap(hooksPathsIn);
  const state = [link, steady(config), local, textOf(path.join(common, 'info', 'attributes')), chosen, ...[path.join(common, 'hooks'), ...chosen.flatMap((value) => hookFolders(worktree, value))].map(folderState)];
  return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

/** Whether the config or the hooks are no longer what they were when a build of this job began and was not checked since. */
function configChanged(job: { worktree?: string; builderBaseline?: { config: string } }): boolean {
  return job.worktree !== undefined && job.builderBaseline !== undefined && gitFingerprint(job.worktree) !== job.builderBaseline.config;
}

/** A ref that was deleted and whose commit is nowhere in the base branch, nor in a merged pull request of the branch. */
async function lost(git: GuardGit, watched: Watched, ref: string, oid: string): Promise<boolean> {
  try {
    await git.fetch(watched.repoDir, [`refs/heads/${watched.baseBranch}`]);
    if (await git.isAncestor(watched.worktree, oid, watched.baseRef)) return false;
    if (!ref.startsWith('refs/heads/') || watched.mergedPr === undefined) return true;
    return !(await watched.mergedPr(ref.slice('refs/heads/'.length), oid));
  } catch {
    return true;
  }
}

/** Whether the job's own branch changed on the remote, or a branch or tag disappeared that nothing explains. */
async function remoteTouched(git: GuardGit, watched: Watched, before: Record<string, string>): Promise<boolean> {
  const after = await git.remoteRefs(watched.repoDir);
  const own = `refs/heads/${watched.branch}`;
  if (before[own] !== after[own]) return true;
  const others = new Set(watched.others.map((branch) => `refs/heads/${branch}`));
  const gone = Object.entries(before).filter(([ref]) => !(ref in after) && !others.has(ref));
  const unexplained = await Promise.all(gone.map(([ref, oid]) => lost(git, watched, ref, oid)));
  return unexplained.includes(true);
}

export { configChanged, gitFingerprint, remoteTouched };
export type { GuardGit, Watched };
