// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which sessions the merge queue is for: those of a project that has it on, in a folder of its repository. A session
// is known to the queue by its name in its squad, which stays when its id changes and while it is closed.

import { randomUUID } from 'node:crypto';
import { isInside } from '../real-path';
import { repositoryOf } from './repositories';
import type { Repository } from './repositories';
import { readSettings } from './settings';
import type { QueueSettings, SettingsStore } from './settings';
import type { RunGit } from './worktree-git';

/** What the queue asks of the app about sessions (app/session-control-wiring.ts). */
export interface SessionHost {
  /** A session that runs, by its current id: where it runs and the project it is filed in. */
  liveSession(id: string): { folder: string; projectId: string | null } | null;
  getMeta(id: string): { squadId?: string | null; squadName?: string | null; launchedBy?: string | null } | null | undefined;
  setSessionLaunch(id: string, link: { launchedBy: string | null; squadId: string; squadName: string }): unknown;
  squadMembers(squadId: string): { sessionId: string; squadName: string | null }[];
  post(message: { squadId: string; from: string; to: string; subject: string; body: string }): { number: number };
  wake(id: string, line: string): void;
  hasTools(id: string): boolean;
}

export interface PlaceDeps {
  host: SessionHost;
  git: RunGit;
  store: SettingsStore;
  projects: () => { id: string; root: string }[];
}

/** The queue of a session's folder. */
export interface Place {
  projectId: string;
  folder: string;
  repository: Repository;
  settings: QueueSettings;
}

const isOn = (deps: PlaceDeps, projectId: string): boolean => readSettings(deps.store, projectId).enabled;

/** Whether any project has the queue on: without one, nothing is asked of git. */
export const anyQueue = (deps: PlaceDeps): boolean => deps.projects().some((project) => isOn(deps, project.id));

/** The queue of one of these projects for the repository `folder` is in. */
async function queueFor(deps: PlaceDeps, folder: string, projectIds: string[]): Promise<Place | null> {
  const on = projectIds.map((id) => ({ projectId: id, settings: readSettings(deps.store, id) })).filter((row) => row.settings.enabled);
  if (!on.length) return null;
  const repository = await repositoryOf(deps.git, folder);
  if (!repository) return null;
  const found = on.find((row) => row.settings.repository === repository.root);
  return found ? { ...found, folder, repository } : null;
}

/** Null for a session the queue is not for. */
export async function placeOf(deps: PlaceDeps, sessionId: string): Promise<Place | null> {
  const live = deps.host.liveSession(sessionId);
  if (!live) return null;
  const projectId = live.projectId ?? deps.projects().find((project) => isInside(live.folder, project.root))?.id;
  return projectId ? queueFor(deps, live.folder, [projectId]) : null;
}

/** For a caller that is known only by the folder of its connection. */
export function placeOfFolder(deps: PlaceDeps, folder: string): Promise<Place | null> {
  return queueFor(
    deps,
    folder,
    deps.projects().map((project) => project.id),
  );
}

/** Who a session is to the queue: `name@squad`. */
export interface Address {
  squadId: string;
  name: string;
}

export const ownerOf = ({ squadId, name }: Address): string => `${name}@${squadId}`;

export function addressOf(owner: string): Address | null {
  const at = owner.indexOf('@');
  return at > 0 && at < owner.length - 1 ? { name: owner.slice(0, at), squadId: owner.slice(at + 1) } : null;
}

/** The session's address. One without a squad is the lead of a squad of its own from now on. */
export function addressFor(host: SessionHost, sessionId: string): Address {
  const meta = host.getMeta(sessionId);
  if (meta?.squadId && meta.squadName) return { squadId: meta.squadId, name: meta.squadName };
  const address = { squadId: randomUUID(), name: 'lead' };
  host.setSessionLaunch(sessionId, { launchedBy: meta?.launchedBy || null, squadId: address.squadId, squadName: address.name });
  return address;
}
