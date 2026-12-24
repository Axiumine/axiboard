// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipelines-target.ts — the GitLab project a folder is, for the Pipelines view's calls: the folder's remotes and the
// hosts glab holds a token for, as the status of the tab reads them. The hosts glab knows are kept for a minute:
// asking glab for them reaches every host it is set up for.

import { trustedHosts, whyNoProject } from './hosts';
import type { TrustedHosts } from './hosts';
import { Remembered } from './pipelines-common';
import type { Failed } from './pipelines-common';
import { resolveProject } from './remote';
import type { ProjectTarget } from './remote';

const HOSTS_TTL_MS = 60_000;
const hostsKept = new Remembered<TrustedHosts>(HOSTS_TTL_MS, 1);

async function hostsNow(): Promise<TrustedHosts> {
  const kept = hostsKept.get('hosts');
  if (kept) return kept;
  const word = await trustedHosts();
  // Once glab is there it is seen at once.
  if (word.failure?.code !== 'glab-missing') hostsKept.set('hosts', word);
  return word;
}

/** The project of the folder `dir` on the remote asked for (or the usual one), or why there is none. */
export async function targetFor(dir: string, remote: string | null): Promise<{ target: ProjectTarget; failure?: undefined } | { failure: Failed; target?: undefined }> {
  const { hosts, failure } = await hostsNow();
  if (failure?.code === 'glab-missing') return { failure };
  const resolved = await resolveProject(dir, { remoteName: remote, trusted: hosts });
  return resolved.failure ? { failure: whyNoProject(resolved.failure, failure) } : { target: resolved.target };
}
