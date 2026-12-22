// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the signals of a condition hold now: the branch heads of each repository
// of the task, local and on its remote, what GitHub or GitLab say of it
// (forge-signals.ts), and what its command prints. Nothing is fetched or changed. The reasons for what could not
// be read are fixed words: git's own may name a remote's address.
import path from 'path';
import { present } from '../../common/present';
import { gitEnv, run } from '../git-exec';
import { outputOf, runCommand } from './command';
import type { Condition, FolderState } from './condition';
import { forgeSignals } from './forge-signals';
import type { Place, Reading } from './watch';

/** How long the remote may take to list its branches, and how long that list may be. */
const REMOTE_LIMIT_MS = 30_000;
const REMOTE_MAX_BYTES = 4 * 1024 * 1024;

// Nobody is in front of a check: no password window of any kind.
const NO_PROMPTS = { GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never' };

const lines = (text: string): string[] => text.split('\n').filter(Boolean);

/** The repository a folder is in, or null when it is in none. */
async function repositoryOf(folder: string): Promise<{ top: string; common: string } | null> {
  try {
    const [top, common] = lines(await run(['rev-parse', '--show-toplevel', '--git-common-dir'], folder));
    return { top: present(top, 'top folder'), common: path.resolve(folder, present(common, 'git folder')) };
  } catch {
    return null;
  }
}

/** One worktree of each repository among `folders`, so its branches are read once. */
async function repositories(folders: string[]): Promise<string[]> {
  const found = new Map<string, string>();
  for (const folder of folders) {
    const repository = await repositoryOf(folder);
    if (repository && !found.has(repository.common)) found.set(repository.common, repository.top);
  }
  return [...found.values()];
}

/** The branch heads of the remote: origin, else the first one; none without a remote. */
async function remoteHeads(dir: string): Promise<string[]> {
  const remotes = lines(await run(['remote'], dir));
  const remote = remotes.includes('origin') ? 'origin' : remotes[0];
  if (!remote) return [];
  // As a tree of its own: the ssh or the helper git starts for it ends with it.
  const listed = await outputOf(
    { file: 'git', args: ['ls-remote', '--heads', remote], cwd: dir, env: { ...gitEnv(), ...NO_PROMPTS } },
    { timeoutMs: REMOTE_LIMIT_MS, maxBytes: REMOTE_MAX_BYTES },
  );
  if (listed === null) throw new Error('git ls-remote did not answer');
  return lines(listed).map(line => present(line.split('\t')[0], 'head'));
}

async function heads(dir: string): Promise<{ read: FolderState; failures: string[] }> {
  const read: FolderState = {};
  const failures: string[] = [];
  try {
    read.local = lines(await run(['for-each-ref', '--format=%(objectname)', 'refs/heads'], dir));
  } catch {
    failures.push('Git could not read the repository');
  }
  try {
    read.remote = await remoteHeads(dir);
  } catch {
    failures.push('the remote did not answer');
  }
  return { read, failures };
}

/** Adds what was read of one repository to the reading. */
function take({ state, failures }: Reading, dir: string, found: { read: FolderState; failures: string[] }): void {
  state[dir] = { ...state[dir], ...found.read };
  failures.push(...found.failures);
}

/** The branch heads of every repository. */
async function commits(dirs: string[], reading: Reading): Promise<void> {
  for (const [dir, found] of await Promise.all(dirs.map(async dir => [dir, await heads(dir)] as const))) take(reading, dir, found);
}

/** Failed checks and pull requests, of the repositories on GitHub or GitLab: one that is on neither says nothing while another is. */
async function forges(condition: Condition, dirs: string[], reading: Reading): Promise<void> {
  const found = await Promise.all(dirs.map(async dir => [dir, await forgeSignals(dir, condition)] as const));
  for (const [dir, forge] of found) {
    if (forge) take(reading, dir, forge);
  }
  if (found.every(([, forge]) => !forge)) reading.failures.push('no GitHub or GitLab remote');
}

/** The signals that are read from the repositories of the task. */
async function repositorySignals(condition: Condition, place: Place): Promise<Reading> {
  const reading: Reading = { state: {}, failures: [] };
  const dirs = await repositories(place.folders);
  if (!dirs.length) return { state: {}, failures: ['no Git repository to check'] };
  if (condition.commits) await commits(dirs, reading);
  if (condition.checks || condition.pulls) await forges(condition, dirs, reading);
  return reading;
}

/** Everything the condition names, read now. The command runs in the task's own folder. */
async function readSignals(condition: Condition, place: Place, env: NodeJS.ProcessEnv): Promise<Reading> {
  const inRepositories = condition.commits || condition.checks || condition.pulls;
  const reading: Reading = inRepositories ? await repositorySignals(condition, place) : { state: {}, failures: [] };
  if (condition.command) {
    const result = await runCommand(condition.command, place.cwd, env);
    if (result.failed === undefined) reading.state[''] = { command: result.hash };
    else reading.failures.push(result.failed);
  }
  return { state: reading.state, failures: [...new Set(reading.failures)] };
}

/**
 * Whether one of `fresh`, heads that no saved one names, is a commit not seen
 * before: one this repository does not have (the remote's, never fetched), or
 * one that no `known` head reaches. null when git cannot say.
 */
async function unseenCommits(dir: string, fresh: string[], known: string[]): Promise<boolean | null> {
  try {
    const revisions = (args: string[], input: string[]) => run(['rev-list', ...args, '--ignore-missing', '--stdin'], dir, { input: input.join('\n') });
    const here = lines(await revisions(['--no-walk'], fresh));
    if (here.length < fresh.length) return true;
    return !!(await revisions(['--max-count=1'], [...here, ...known.map(head => `^${head}`)]));
  } catch {
    return null;
  }
}

export { readSignals, unseenCommits };
