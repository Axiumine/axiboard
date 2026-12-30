// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// status.ts — what the Git tab shows of GitLab before it shows anything of GitLab: is glab there, which project is this
// folder, and is glab signed in to the host of that project. Each answer tells what is missing in words that say
// what to do next, so the tab can show it as its empty state.

import { glabFailure } from './glab';
import type { GlabError, GlabLocation } from './glab';
import { glabHosts, knownHosts, whyNoProject } from './hosts';
import type { HostLogin, HostsResult } from './hosts';
import { resolveProject } from './remote';
import type { ProjectTarget, TargetFailure } from './remote';

/** What the tab knows about a folder, in the order the tab needs it. */
export type Status =
  | { state: 'ready'; target: ProjectTarget; hosts: HostLogin[] }
  | { state: 'glab-missing'; error: string }
  | { state: 'no-project'; error: string; otherHosts: string[]; hosts: HostLogin[] }
  | { state: 'signed-out'; target: ProjectTarget; hosts: HostLogin[]; error: string }
  | { state: 'failed'; error: string; code: string };

const SILENT = /did not answer within/;

/** The command that signs in to `host`, naming a bundled glab by its full path (it is not on the PATH). */
function signInCommand(host: string, glab: GlabLocation | null): string {
  const program = glab?.source === 'bundled' ? `"${glab.path}"` : 'glab';
  return host === 'gitlab.com' ? `${program} auth login` : `${program} auth login --hostname ${host}`;
}

/**
 * A folder with no project: no GitLab remote (with the hosts it could be on), a folder git cannot read, or hosts nobody
 * knows while glab does not say which are GitLab's.
 */
function withoutProject(failure: TargetFailure, listed: HostsResult): Status {
  // That nobody is signed in is an answer.
  const why = whyNoProject(failure, listed.ok || listed.code === 'glab-auth' ? null : listed);
  if (failure.code === 'git-failed' || why.code !== failure.code) return { state: 'failed', ...why };
  return { state: 'no-project', error: failure.error, otherHosts: failure.otherHosts, hosts: listed.ok ? listed.hosts : [] };
}

/** A glab that said nothing in its time, or had no network, did not say that the login is missing. */
function unlisted({ error, code }: GlabError): Status | null {
  return code === 'network' || SILENT.test(error) ? { state: 'failed', error, code } : null;
}

/**
 * A login that holds a token but whose host glab could not reach (a certificate this computer does not trust, a
 * host that is down): signing in again would not help, so the tab says what happened instead of asking for a login.
 */
function unreached(login: HostLogin | undefined, listed: HostsResult): Status | null {
  if (!listed.ok) return unlisted(listed);
  if (!login?.tokenSource || !login.error) return null;
  const failure = glabFailure({ stdout: '', stderr: login.error, code: 1 });
  if (failure.code !== 'network') return null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- two fixed words, with nothing repeated
  const untrusted = /x509|certificate/i.test(login.error);
  const hint = untrusted ? ' This computer does not trust the certificate of that host: add its certificate authority to the trusted ones, then try again.' : '';
  const said = failure.error.trimEnd();
  const sentence = said.endsWith('.') ? said : said + '.';
  return { state: 'failed', error: sentence + hint, code: failure.code };
}

/**
 * The status of a folder for GitLab's views. `remote` names the remote to use when it is one of the GitLab ones.
 * glab being unable to list its hosts for another reason than being absent does not stop the tab: the host is
 * then taken as it is named, and glab itself answers when a call is made.
 */
export async function projectStatus(dir: string, remote: string | null = null): Promise<Status> {
  const listed = await glabHosts();
  if (!listed.ok && listed.code === 'glab-missing') return { state: 'glab-missing', error: listed.error };
  const hosts = listed.ok ? listed.hosts : [];
  const glab = listed.ok ? listed.glab : null;
  const resolved = await resolveProject(dir, { remoteName: remote, trusted: knownHosts(hosts) });
  if (resolved.failure) return withoutProject(resolved.failure, listed);
  const login = hosts.find((h) => h.host === resolved.target.host);
  if (login?.signedIn) return { state: 'ready', target: resolved.target, hosts };
  const stopped = unreached(login, listed);
  if (stopped) return stopped;
  return { state: 'signed-out', target: resolved.target, hosts, error: `Sign in to ${resolved.target.host}: in a terminal, run ${signInCommand(resolved.target.host, glab)}, then try again.` };
}
