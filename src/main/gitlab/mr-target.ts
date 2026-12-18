// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// mr-target.ts — what every merge request call needs first: the GitLab project of the folder (and the remote picked),
// the signed-in user of its host, and the failures in the words the view shows. The project is read through
// projectStatus (glab, the remote, the sign-in), and kept for a minute: a page of the view makes several calls.

import { restGet } from './api';
import type { ErrorShape } from './glab';
import { projectStatus } from './status';
import type { ProjectTarget } from './remote';

/** How long a folder's project and a host's user are kept. */
export const TARGET_TTL_MS = 60_000;

export type Failure = ErrorShape & { remotes?: unknown };

/** The project, or why there is none: an error result with the state the status had. */
export type TargetOutcome = { target: ProjectTarget; failure?: undefined } | { failure: Failure; target?: undefined };

interface Kept<T> { value: T; at: number }

/** What was kept: the projects by folder and remote, the users by host. Tests empty them. */
export const caches = { projects: new Map<string, Kept<TargetOutcome>>(), users: new Map<string, Kept<string | null>>() };

/** The status of a folder as a result: the project when ready, else the error in words with a code. */
async function readOutcome(dir: string, remote: string | null): Promise<TargetOutcome> {
  const status = await projectStatus(dir, remote);
  if (status.state === 'ready') return { target: status.target };
  if (status.state === 'glab-missing') return { failure: { error: status.error, code: 'glab-missing' } };
  if (status.state === 'signed-out') return { failure: { error: status.error, code: 'glab-auth' } };
  if (status.state === 'no-project') return { failure: { error: status.error, code: 'no-project' } };
  return { failure: { error: status.error, code: status.code } };
}

/** The GitLab project of a folder for a remote (or the default one), kept for a minute when it was found. */
export async function targetFor(dir: string, remote: string | null = null): Promise<TargetOutcome> {
  const key = `${dir}\n${remote ?? ''}`;
  const kept = caches.projects.get(key);
  if (kept && Date.now() - kept.at < TARGET_TTL_MS) return kept.value;
  const outcome = await readOutcome(dir, remote);
  if (outcome.target) caches.projects.set(key, { value: outcome, at: Date.now() });
  return outcome;
}

/** The user name signed in on `host`, or null when it cannot be read. */
export async function currentUser(host: string): Promise<string | null> {
  const kept = caches.users.get(host);
  if (kept && Date.now() - kept.at < TARGET_TTL_MS) return kept.value;
  const answer = await restGet<{ username?: unknown } | null>({ host }, 'user');
  const name = !('error' in answer) && typeof answer.json?.username === 'string' ? answer.json.username : null;
  if (name) caches.users.set(host, { value: name, at: Date.now() });
  return name;
}

/** The remotes the view can offer, as the tab names them. */
export function remotesOf(target: ProjectTarget): { name: string; slug: string }[] {
  return target.remotes.map(remote => ({ name: remote.name, slug: remote.slug }));
}

/** What every answer of a project carries: its remote, the remotes, and where the project is. */
export function targetSummary(target: ProjectTarget): { remote: string; remotes: { name: string; slug: string }[]; host: string; fullPath: string } {
  return { remote: target.remote, remotes: remotesOf(target), host: target.host, fullPath: target.path };
}
