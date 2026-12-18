// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues-viewer.ts — who is reading a project's issues and what role they have in it: the signed-in account (`user`)
// and its access to the project (`projects/<path>`, whose `permissions` carry the role of the project and of its
// group). Kept for a few minutes: it changes rarely, and the issue pages ask for it with every page of notes.

import { projectEndpoint, restGet } from './api';
import { flag, num, rec, str } from './issues-common';
import type { Viewer } from './issues-notes';
import type { ProjectTarget } from './remote';

export const VIEWER_TTL_MS = 5 * 60_000;

const known = new Map<string, { viewer: Viewer | null; at: number }>();

/** Forget the viewers read so far (tests). */
export function forgetViewers(): void {
  known.clear();
}

/** The highest role GitLab gives the account: its own in the project, or the group's. */
function levelOf(project: unknown): number {
  const permissions = rec(rec(project)?.permissions);
  return Math.max(num(rec(permissions?.project_access)?.access_level), num(rec(permissions?.group_access)?.access_level));
}

async function read(target: ProjectTarget): Promise<Viewer | null> {
  const [user, project] = await Promise.all([restGet(target, 'user'), restGet(target, projectEndpoint(target))]);
  const account = 'error' in user ? null : rec(user.json);
  if (!account || !num(account.id)) return null;
  return { id: String(num(account.id)), login: str(account.username), admin: flag(account.is_admin), level: 'error' in project ? 0 : levelOf(project.json) };
}

/** The account reading `target`'s project, or null when GitLab does not say (the page then offers no change). */
export async function viewerFor(target: ProjectTarget): Promise<Viewer | null> {
  const key = `${target.host}/${target.path}`;
  const hit = known.get(key);
  if (hit && Date.now() - hit.at < VIEWER_TTL_MS) return hit.viewer;
  const viewer = await read(target);
  // What could not be read is asked again next time.
  if (viewer) known.set(key, { viewer, at: Date.now() });
  return viewer;
}
