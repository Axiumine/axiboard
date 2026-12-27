// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hosts.ts — the GitLab hosts glab is set up for: `glab auth status -a -F json`.
//
// A host glab knows is one the user signed in to (gitlab.com, or a self-managed
// server by `glab auth login --hostname`): that is how the app learns which
// host named git.example.com is a GitLab, and it is the only place such a host
// is ever named. The token stays with glab: only the host, whether the login
// still works and where its token comes from are read.

import { glabFailure, runGlab, thrownFailure } from './glab';
import type { GlabError, GlabLocation, GlabResult } from './glab';
import type { TargetFailure } from './remote';
import { fieldOf, isList } from '../../common/unknown-values';

/** One host glab knows. */
export interface HostLogin {
  host: string;
  /** The login works: glab asked the host and was let in. */
  signedIn: boolean;
  /** Where glab finds the token (keyring, config file, environment), or null when it has none for this host. */
  tokenSource: string | null;
  /** What the host answered when the login does not work. */
  error: string | null;
}

/** The hosts, and the glab that told (a bundled one is named in full when the user is asked to sign in). */
export type HostsResult = { ok: true; hosts: HostLogin[]; glab: GlabLocation | null } | GlabError;

const hostName = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');

/** A host of glab's answer as a HostLogin, or null for one without a name. */
/** One entry of the list: glab gives its `host`, `state`, `error` and `token_source`. */
function loginOf(entry: unknown): HostLogin | null {
  const host = hostName(fieldOf(entry, 'host'));
  if (!host) return null;
  const source = fieldOf(entry, 'token_source');
  const said = fieldOf(entry, 'error');
  const tokenSource = typeof source === 'string' && source !== 'none' ? source : null;
  const error = typeof said === 'string' && said ? said : null;
  return { host, signedIn: tokenSource !== null && error === null && fieldOf(entry, 'state') !== 'error', tokenSource, error };
}

function parseHosts(stdout: string): HostLogin[] | null {
  let parsed: { hosts?: unknown };
  try {
    parsed = JSON.parse(stdout) as { hosts?: unknown };
  } catch {
    return null;
  }
  if (!isList(parsed.hosts)) return null;
  const logins: HostLogin[] = [];
  for (const entry of parsed.hosts) {
    const login = loginOf(entry);
    if (login) logins.push(login);
  }
  return logins;
}

/**
 * The hosts glab is set up for. glab exits 1 when any of them does not answer, with the list on stdout all the
 * same, so the list is read whatever the exit code; a failure is glab missing, or an answer that is no list.
 */
export async function readHosts(options: { timeoutMs?: number } = {}): Promise<HostsResult> {
  let result: GlabResult;
  try {
    result = await runGlab(['auth', 'status', '--all', '--output', 'json'], options);
  } catch (err) {
    return thrownFailure(err);
  }
  const hosts = parseHosts(result.stdout);
  if (hosts) return { ok: true, hosts, glab: result.glab ?? null };
  return result.code === 0 ? { error: 'glab gave its hosts in a form the app cannot read.', code: 'glab-failed' } : glabFailure(result);
}

let asking: Promise<HostsResult> | null = null;

/**
 * The same, asked once for all who want it at the same time: to tell, glab calls every host. After a login only a `fresh`
 * question will do, and not the answer to one asked before it.
 */
export function glabHosts({ fresh = false }: { fresh?: boolean } = {}): Promise<HostsResult> {
  if (asking && !fresh) return asking;
  const mine = readHosts();
  asking = mine;
  void mine.finally(() => {
    if (asking === mine) asking = null;
  });
  return mine;
}

/** The hosts the app takes as GitLab's on glab's word: every one glab holds a token for. */
export function knownHosts(hosts: HostLogin[]): Set<string> {
  return new Set(hosts.filter((login) => login.tokenSource !== null).map((login) => login.host));
}

/** The hosts to take as GitLab's; while glab does not tell them, none, with why. */
export interface TrustedHosts {
  hosts: Set<string>;
  failure: GlabError | null;
}

export async function trustedHosts(): Promise<TrustedHosts> {
  const listed = await glabHosts();
  return listed.ok ? { hosts: knownHosts(listed.hosts), failure: null } : { hosts: new Set(), failure: listed };
}

/**
 * Why a folder has no GitLab project. One with a remote on a host nobody knows may well have one that only glab can tell:
 * when glab failed, that is the reason, and not that there is no remote.
 */
export function whyNoProject(found: TargetFailure, glab: GlabError | null): { error: string; code: string } {
  return glab && found.code === 'no-remote' && found.otherHosts.length ? { error: glab.error, code: glab.code } : { error: found.error, code: found.code };
}
