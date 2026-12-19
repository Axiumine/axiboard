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
import type { GlabError, GlabLocation } from './glab';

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

interface StatusHost {
  host?: unknown;
  state?: unknown;
  error?: unknown;
  token_source?: unknown;
}

const hostName = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');

/** A host of glab's answer as a HostLogin, or null for one without a name. */
function loginOf(entry: StatusHost): HostLogin | null {
  const host = hostName(entry.host);
  if (!host) return null;
  const tokenSource = typeof entry.token_source === 'string' && entry.token_source !== 'none' ? entry.token_source : null;
  const error = typeof entry.error === 'string' && entry.error ? entry.error : null;
  return { host, signedIn: tokenSource !== null && error === null && entry.state !== 'error', tokenSource, error };
}

function parseHosts(stdout: string): HostLogin[] | null {
  let parsed: { hosts?: unknown };
  try { parsed = JSON.parse(stdout) as { hosts?: unknown }; } catch { return null; }
  if (!Array.isArray(parsed.hosts)) return null;
  const logins: HostLogin[] = [];
  for (const entry of parsed.hosts as StatusHost[]) {
    const login = loginOf(entry);
    if (login) logins.push(login);
  }
  return logins;
}

/**
 * The hosts glab is set up for. glab exits 1 when any of them does not answer, with the list on stdout all the
 * same, so the list is read whatever the exit code; a failure is glab missing, or an answer that is no list.
 */
export async function glabHosts(): Promise<HostsResult> {
  let result;
  try {
    result = await runGlab(['auth', 'status', '--all', '--output', 'json'], {});
  } catch (err) {
    return thrownFailure(err);
  }
  const hosts = parseHosts(result.stdout);
  if (hosts) return { ok: true, hosts, glab: result.glab ?? null };
  return result.code === 0 ? { error: 'glab gave its hosts in a form the app cannot read.', code: 'glab-failed' } : glabFailure(result);
}

/** The hosts the app takes as GitLab's on glab's word: every one glab holds a token for. */
export function knownHosts(hosts: HostLogin[]): Set<string> {
  return new Set(hosts.filter(login => login.tokenSource !== null).map(login => login.host));
}
