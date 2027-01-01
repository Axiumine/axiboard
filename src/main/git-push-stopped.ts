// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A push that can be stopped, and what is said of it then: stopping git does not take back what it sent, so the remote
// is read again.

import { execGit, gitCtx, spawnGit } from './git-actions-run';
import type { GitSpawnOptions } from './git-actions-run';
import { fullyQualifyBranch, fullyQualifyTag } from './git-actions-refs';

/** How long the remote gets to say how it is. */
const LOOK_MS = 5000;

const short = (hash: string): string => hash.slice(0, 7);

/** The commit the remote's `ref` is at: '' when it has none, null when that cannot be read in a few seconds. */
async function headOnRemote(dir: string, remote: string, ref: string): Promise<string | null> {
  try {
    // Where pushes go, which is not always where fetches come from.
    const url = (await execGit(['remote', 'get-url', '--push', remote], gitCtx(dir))).trim();
    const listed = await spawnGit(['ls-remote', '--', url, ref], { cwd: dir, signal: AbortSignal.timeout(LOOK_MS) });
    return (
      listed
        .split('\n')
        .find((line) => line.endsWith(`\t${ref}`))
        ?.split('\t', 1)
        .join('') ?? ''
    );
  } catch {
    return null;
  }
}

/** What was being pushed, and what kind of ref it is. */
interface Sent {
  name: string;
  kind: 'branch' | 'tag';
}

/** How the remote the push was stopped at is now, beside what was being sent. */
function remoteWords({ name, kind }: Sent, remote: string, { mine, theirs }: { mine: string; theirs: string | null }): string {
  if (theirs === null) return `${remote} could not be read: look at it before pushing again.`;
  if (theirs === '') return `${remote} has no ${kind} ${name} now.`;
  const yours = `your ${kind === 'tag' ? 'tag' : 'commit'} ${short(mine)}`;
  if (theirs === mine) return `${name} on ${remote} is now at ${yours}: it arrived.`;
  return `${name} on ${remote} is at ${short(theirs)} now, not at ${yours}: look again before pushing.`;
}

/** Where the push was stopped: the remotes in their order, and the one it was at. */
interface Stop {
  targets: string[];
  at: number;
}

/** The error of a stopped push: `how` the remote it was at is, and what that leaves the others with. */
function stopped(how: string, { targets, at }: Stop): Error {
  const [done, rest] = [targets.slice(0, at), targets.slice(at + 1)];
  const words = ['What was already sent may have arrived.', how, ...(done.length ? [`Already pushed to ${done.join(', ')}.`] : []), ...(rest.length ? [`Nothing was sent to ${rest.join(', ')}.`] : [])];
  return Object.assign(new Error('The push was stopped'), { afterStop: words.join(' ') });
}

/** The error of a push stopped at `targets[at]`, with where that left every remote in `afterStop`. */
export async function stoppedPush(dir: string, name: string, { targets, at, kind = 'branch' }: Stop & { kind?: Sent['kind'] }): Promise<Error> {
  const ref = kind === 'tag' ? fullyQualifyTag(name) : fullyQualifyBranch(name);
  const remote = targets.slice(at, at + 1).join('');
  const [mine, theirs] = await Promise.all([execGit(['rev-parse', ref], gitCtx(dir)), headOnRemote(dir, remote, ref)]);
  return stopped(remoteWords({ name, kind }, remote, { mine: mine.trim(), theirs }), { targets, at });
}

/** The same for a push that takes a ref away from the remote. */
export function stoppedRemoval(stop: Stop): Error {
  return stopped(`Look at ${stop.targets.slice(stop.at, stop.at + 1).join('')} before doing it again.`, stop);
}

/** A push that ends with all it started when it is stopped; `told` then says where that left the remote. */
export async function stoppablePush(argv: string[], options: GitSpawnOptions, told: () => Error | Promise<Error>): Promise<void> {
  await spawnGit(argv, options).catch(async (err: unknown) => {
    // Cancelled, or out of time: the remote may have moved all the same.
    throw options.signal?.aborted ? await told() : err;
  });
}
