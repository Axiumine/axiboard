// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// builder-guard.ts: what the engine looks at, besides the pushes outside the job branch, after a build of the OpenCode builder,
// whose shell is held back by patterns on the text of its commands only (opencode-args.ts):
//   - the git config and the hooks of the repository: the engine runs git in the worktree and pushes from it afterwards, so
//     whatever they name would run as the user. They are read as files, before any git command;
//   - the job's own branch on the remote, which only the engine pushes;
//   - a branch or a tag deleted on the remote, unless its commit is in the base branch (a merged pull request) or it is the
//     branch of another job (the factory removes those itself).

import fs from 'node:fs';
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
}

/** The sections of a git config that git and the engine write by themselves while jobs run: branches, and a submodule with no command. */
function steady(config: string): string {
  const sections: string[][] = [[]];
  for (const line of config.split('\n').filter((one) => one.trim() !== '')) {
    if (line.trimStart().startsWith('[')) sections.push([line]);
    else sections.at(-1)?.push(line);
  }
  return sections.filter((lines) => !written(lines)).map((lines) => lines.join('\n')).join('\n');
}

/** Whether a section is one of those. */
function written(lines: string[]): boolean {
  const head = (lines.at(0) ?? '').trimStart().toLowerCase();
  if (head.startsWith('[branch ')) return true;
  return head.startsWith('[submodule ') && !lines.some((line) => line.trimStart().toLowerCase().startsWith('update'));
}

function textOf(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function namesIn(dir: string): string[] {
  try {
    return fs.readdirSync(dir).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** What git is told to run or read in a linked worktree: its `.git` file, the config files, the attributes and the hooks. */
function gitFingerprint(worktree: string): string {
  const link = textOf(path.join(worktree, '.git'));
  const own = path.resolve(worktree, link.replace(/^gitdir:/, '').trim());
  const common = path.resolve(own, textOf(path.join(own, 'commondir')).trim());
  const hooks = path.join(common, 'hooks');
  return JSON.stringify([
    link,
    steady(textOf(path.join(common, 'config'))),
    textOf(path.join(own, 'config.worktree')),
    textOf(path.join(common, 'info', 'attributes')),
    ...namesIn(hooks).map((name) => [name, textOf(path.join(hooks, name))]),
  ]);
}

/** A ref that was deleted and whose commit is nowhere in the base branch. */
async function lost(git: GuardGit, watched: Watched, oid: string): Promise<boolean> {
  try {
    await git.fetch(watched.repoDir, [`refs/heads/${watched.baseBranch}`]);
    return !(await git.isAncestor(watched.worktree, oid, watched.baseRef));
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
  const unexplained = await Promise.all(gone.map(([, oid]) => lost(git, watched, oid)));
  return unexplained.includes(true);
}

export { gitFingerprint, remoteTouched };
export type { GuardGit, Watched };
