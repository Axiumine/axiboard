// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the signals of a condition hold now, read on this computer: the branch
// heads of each repository of the task, local and on its remote, and what its
// command prints. Nothing is fetched or changed. The reasons for what could not
// be read are fixed words: git's own may name a remote's address.
import path from 'path';
import { present } from '../../common/present';
import { run } from '../git-exec';
import { runCommand } from './command';
import type { Condition, FolderState, State } from './condition';
import type { Place, Reading } from './watch';

/** How long the remote may take to list its branches. */
const REMOTE_LIMIT_MS = 30_000;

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
  const listed = await run(['ls-remote', '--heads', remote], dir, { limitMs: REMOTE_LIMIT_MS, env: NO_PROMPTS });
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

/** The signals that are read from the repositories of the task. */
async function repositorySignals(condition: Condition, place: Place): Promise<Reading> {
  const state: State = {};
  const dirs = await repositories(place.folders);
  if (!dirs.length) return { state, failures: ['no Git repository to check'] };
  // Failed checks and pull requests have no reader yet: they are never news, and say so.
  const failures = condition.checks || condition.pulls ? ['failed checks and pull requests cannot be read yet'] : [];
  if (condition.commits) {
    for (const [dir, found] of await Promise.all(dirs.map(async dir => [dir, await heads(dir)] as const))) {
      state[dir] = found.read;
      failures.push(...found.failures);
    }
  }
  return { state, failures };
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
