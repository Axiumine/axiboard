// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// status.ts — what the GitLab tab shows before it shows anything of GitLab: is glab there, which project is this
// folder, and is glab signed in to the host of that project. Each answer tells what is missing in words that say
// what to do next, so the tab can show it as its empty state.

import type { GlabLocation } from './glab';
import { glabHosts, knownHosts } from './hosts';
import type { HostLogin } from './hosts';
import { resolveProject } from './remote';
import type { ProjectTarget, TargetFailure } from './remote';

/** What the tab knows about a folder, in the order the tab needs it. */
export type Status =
  | { state: 'ready'; target: ProjectTarget; hosts: HostLogin[] }
  | { state: 'glab-missing'; error: string }
  | { state: 'no-project'; error: string; otherHosts: string[]; hosts: HostLogin[] }
  | { state: 'signed-out'; target: ProjectTarget; hosts: HostLogin[]; error: string }
  | { state: 'failed'; error: string; code: string };

/** The command that signs in to `host`, naming a bundled glab by its full path (it is not on the PATH). */
function signInCommand(host: string, glab: GlabLocation | null): string {
  const program = glab?.source === 'bundled' ? `"${glab.path}"` : 'glab';
  return host === 'gitlab.com' ? `${program} auth login` : `${program} auth login --hostname ${host}`;
}

/** A folder with no project: no GitLab remote (with the hosts it could be on) or a folder git cannot read. */
function withoutProject(failure: TargetFailure, hosts: HostLogin[]): Status {
  if (failure.code === 'git-failed') return { state: 'failed', error: failure.error, code: failure.code };
  return { state: 'no-project', error: failure.error, otherHosts: failure.otherHosts, hosts };
}

/**
 * The status of a folder for the GitLab tab. `remote` names the remote to use when it is one of the GitLab ones.
 * glab being unable to list its hosts for another reason than being absent does not stop the tab: the host is
 * then taken as it is named, and glab itself answers when a call is made.
 */
export async function projectStatus(dir: string, remote: string | null = null): Promise<Status> {
  const listed = await glabHosts();
  if (!listed.ok && listed.code === 'glab-missing') return { state: 'glab-missing', error: listed.error };
  const hosts = listed.ok ? listed.hosts : [];
  const glab = listed.ok ? listed.glab : null;
  const resolved = await resolveProject(dir, { remoteName: remote, trusted: knownHosts(hosts) });
  if (resolved.failure) return withoutProject(resolved.failure, hosts);
  const login = hosts.find(h => h.host === resolved.target.host);
  if (login?.signedIn) return { state: 'ready', target: resolved.target, hosts };
  return { state: 'signed-out', target: resolved.target, hosts, error: `Sign in to ${resolved.target.host}: in a terminal, run ${signInCommand(resolved.target.host, glab)}, then try again.` };
}
