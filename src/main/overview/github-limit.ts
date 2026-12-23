// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's limit of requests. It counts them for a login, whatever repository they are for, so when one read hits it
// every GitHub read of that login stops, in every project, until GitHub answers again: asking on only lengthens the
// wait. gh holds one login for each host, which is what the wait goes by. GitLab is never touched.
import { fieldsOf, isRecord } from '../../common/unknown-values';
import { resolveRepo, run } from '../pull-requests';
import { SourceError } from './reading';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** While nobody can say when it answers again. */
const UNKNOWN_WAIT_MS = 15 * MINUTE;
/** GitHub counts by the hour: a time further ahead comes from a clock that is wrong. */
const LONGEST_WAIT_MS = HOUR + MINUTE;

/** The channels whose handler asks GitHub, each with the project and the folder first. A new one goes here. */
const GITHUB_CHANNELS = /^get-(?:pull-requests?|issues?|actions|overlapping-pulls)(?:-|$)/;

export interface GitHubLimitDeps {
  now: () => number;
  /** The GitHub host of a repository's folder. */
  hostOf: (folder: string) => Promise<string>;
  /** When the login of a host is answered again; null when GitHub does not say. */
  resetOf: (host: string) => Promise<number | null>;
}

export interface GitHubLimit {
  /** Makes `call`, which asks `channel` with `args`, unless the limit stops it; then it throws what to tell the user. */
  guard<R>(channel: string, args: readonly unknown[], call: () => Promise<R>): Promise<R>;
}

/** The folder a call asks GitHub about, or null for a call that does not reach GitHub. */
function folderAsked(channel: string, [, folder, opts]: readonly unknown[]): string | null {
  if (!GITHUB_CHANNELS.test(channel) || fieldsOf(opts)['forge'] === 'gitlab') return null;
  return typeof folder === 'string' ? folder : '';
}

/** gh says it in GitHub's own words, the Actions with a code (actions.ts). */
function limitIn(error: unknown): SourceError | null {
  if (!(error instanceof SourceError)) return null;
  return error.code === 'rate-limited' || /rate limit|\bHTTP 429\b/i.test(error.message) ? error : null;
}

function limitError(until: number): SourceError {
  const time = new Date(until).toTimeString().slice(0, 5);
  return new SourceError(`GitHub's limit of requests is used up. It can be read again from ${time}.`, { code: 'rate-limited', resetAt: until });
}

/** The waits in force, one for each host. */
function createWaits({ now, resetOf }: Pick<GitHubLimitDeps, 'now' | 'resetOf'>) {
  /** When each host is asked again. */
  const waits = new Map<string, number>();
  /** The waits being worked out, one for all the reads that hit the limit together. */
  const starting = new Map<string, Promise<number>>();

  function inForce(host: string): number | null {
    const until = waits.get(host);
    if (until === undefined) return null;
    const left = until - now();
    if (left > 0 && left <= LONGEST_WAIT_MS) return until;
    waits.delete(host);
    return null;
  }

  async function workOut(host: string, error: SourceError): Promise<number> {
    const reset = error.resetAt ?? await resetOf(host).catch(() => null);
    const wait = reset === null ? UNKNOWN_WAIT_MS : Math.min(Math.max(reset - now(), MINUTE), HOUR);
    // To the full minute, which is what the user reads.
    const until = Math.ceil((now() + wait) / MINUTE) * MINUTE;
    waits.set(host, until);
    return until;
  }

  return {
    isEmpty: (): boolean => waits.size === 0 && starting.size === 0,
    /** Until when the host waits, or null when it does not. */
    of: async (host: string): Promise<number | null> => await starting.get(host) ?? inForce(host),
    /** The host waits from now on, for what GitHub says of its limit. */
    start(host: string, error: SourceError): Promise<number> {
      const known = starting.get(host);
      if (known) return known;
      const work = workOut(host, error).finally(() => { starting.delete(host); });
      starting.set(host, work);
      return work;
    },
  };
}

export function createGitHubLimit({ hostOf, ...deps }: GitHubLimitDeps): GitHubLimit {
  const waits = createWaits(deps);
  const hostAsked = (folder: string): Promise<string> => hostOf(folder).catch(() => 'github.com');

  async function stopIfWaiting(folder: string): Promise<void> {
    if (waits.isEmpty()) return;
    const until = await waits.of(await hostAsked(folder));
    if (until !== null) throw limitError(until);
  }

  return {
    async guard(channel, args, call) {
      const folder = folderAsked(channel, args);
      if (folder === null) return call();
      await stopIfWaiting(folder);
      try {
        return await call();
      } catch (error) {
        const limit = limitIn(error);
        if (!limit) throw error;
        const host = await hostAsked(folder);
        throw limitError(await waits.of(host) ?? await waits.start(host, limit));
      }
    },
  };
}

/** The host of the remote the app reads pull requests and runs from. */
export async function gitHubHostOf(folder: string): Promise<string> {
  return (await resolveRepo(folder))?.host ?? 'github.com';
}

/** What `gh api rate_limit` says, a question that does not count: the latest reset among the limits that are used up. */
export async function gitHubResetOf(host: string): Promise<number | null> {
  const { stdout, code } = await run(['api', '--hostname', host, 'rate_limit']);
  if (code !== 0) return null;
  const limits = Object.values(fieldsOf(fieldsOf(JSON.parse(stdout))['resources'])).filter(isRecord);
  const resets = limits.flatMap(({ remaining, reset }) => (remaining === 0 && typeof reset === 'number' ? [reset * 1000] : []));
  return resets.length ? Math.max(...resets) : null;
}
