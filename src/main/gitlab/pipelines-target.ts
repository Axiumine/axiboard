// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipelines-target.ts — the GitLab project a folder is, for the Pipelines view's calls: the folder's remotes and the
// hosts glab holds a token for, as the status of the tab reads them. The hosts glab knows are kept for a minute:
// asking glab for them reaches every host it is set up for.

import { glabHosts, knownHosts } from './hosts';
import { Remembered } from './pipelines-common';
import type { Failed } from './pipelines-common';
import { resolveProject } from './remote';
import type { ProjectTarget } from './remote';

const HOSTS_TTL_MS = 60_000;
const hostsKept = new Remembered<Set<string>>(HOSTS_TTL_MS, 1);

/** The hosts to take as GitLab on glab's word: a failure only when glab is not there. */
async function trustedHosts(): Promise<Set<string> | Failed> {
  const kept = hostsKept.get('hosts');
  if (kept) return kept;
  const listed = await glabHosts();
  if (!listed.ok && listed.code === 'glab-missing') return listed;
  const hosts = knownHosts(listed.ok ? listed.hosts : []);
  hostsKept.set('hosts', hosts);
  return hosts;
}

/** Forget the hosts kept (tests). */
export function resetTargets(): void {
  hostsKept.clear();
}

/** The project of the folder `dir` on the remote asked for (or the usual one), or why there is none. */
export async function targetFor(dir: string, remote: string | null): Promise<{ target: ProjectTarget; failure?: undefined } | { failure: Failed; target?: undefined }> {
  const trusted = await trustedHosts();
  if ('error' in trusted) return { failure: trusted };
  const resolved = await resolveProject(dir, { remoteName: remote, trusted });
  if (resolved.failure) return { failure: { error: resolved.failure.error, code: resolved.failure.code } };
  return { target: resolved.target };
}
