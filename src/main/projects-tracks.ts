// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tracks of a project (projects.ts), and the folders its sessions may start in.

import path from 'path';
import crypto from 'crypto';
import { isInside, realOrResolved } from './real-path';
import { present } from '../common/present';
import { state } from './projects-state';
import { isDirectory, PROJECT_STATUSES, shown } from './projects-fs';
import { loadProjectNode, trackNode } from './projects-nodes';
import type { Patch, ProjectRow, TrackRow } from './projects-types';

/**
 * Where sessions start, for a project's default or a track. It has to be the
 * project folder, an attached folder, or somewhere inside one of them; null
 * means "not set" (the project folder, or for a track the project's default).
 * Returns { cwd } or { error }.
 */
type CwdResult = { cwd: string | null; error?: undefined } | { error: string; cwd?: undefined };

export function normalizeCwdWithinProject(project: ProjectRow, cwd: unknown): CwdResult {
  if (cwd === undefined || cwd === null || cwd === '') return { cwd: null };
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return { error: 'Folder must be an absolute path' };
  const resolved = path.resolve(cwd);
  if (!isDirectory(resolved)) return { error: `Not a directory: ${resolved}` };
  const real = realOrResolved(resolved);
  const allowed = [project.root, ...state.db.listProjectFolders(project.id).map((f) => f.path)];
  if (!allowed.some((p) => isInside(real, realOrResolved(p)))) {
    return { error: 'Folder must be the project folder, an attached folder, or inside one of them' };
  }
  return { cwd: resolved };
}

export function normalizeTrackCli(cli: unknown): { cli: string | null; error?: undefined } | { error: string; cli?: undefined } {
  if (cli === undefined || cli === null || cli === '') return { cli: null };
  if (typeof cli !== 'string' || !state.isHarnessId(cli)) return { error: `Unknown CLI: ${shown(cli)}` };
  return { cli };
}

export function createTrack(projectId: string, spec?: { name?: unknown; cwd?: unknown; cli?: unknown } | null) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const name = typeof spec?.name === 'string' ? spec.name.trim() : '';
  if (!spec || !name) return { error: 'Track name is required' };
  const cwd = normalizeCwdWithinProject(project, spec.cwd);
  if (cwd.error !== undefined) return { error: cwd.error };
  const cli = normalizeTrackCli(spec.cli);
  if (cli.error !== undefined) return { error: cli.error };
  const existing = state.db.listTracks(projectId);
  const sortOrder = existing.reduce((max, t) => Math.max(max, t.sortOrder || 0), -1) + 1;
  const row: TrackRow = {
    id: crypto.randomUUID(),
    projectId,
    name,
    cwd: cwd.cwd,
    cli: cli.cli,
    status: 'active',
    sortOrder,
    created: new Date().toISOString(),
  };
  state.db.insertTrack(row);
  state.db.updateProject(projectId, { modified: row.created });
  state.notifyRendererProjectsChanged();
  return { ok: true, track: trackNode(row), project: loadProjectNode(projectId) };
}

interface TrackPatch {
  name?: unknown;
  cwd?: unknown;
  cli?: unknown;
  status?: unknown;
  sortOrder?: unknown;
}

/** One field of a track's patch into the row's: why it is refused, or undefined. */
type TrackStep = (project: ProjectRow, patch: TrackPatch, clean: Patch) => string | undefined;

const TRACK_STEPS: TrackStep[] = [
  (_project, patch, clean) => {
    if (typeof patch.name !== 'string') return undefined;
    const name = patch.name.trim();
    if (!name) return 'Track name is required';
    clean['name'] = name;
    return undefined;
  },
  (project, patch, clean) => {
    if (patch.cwd === undefined) return undefined;
    const cwd = normalizeCwdWithinProject(project, patch.cwd);
    if (cwd.error) return cwd.error;
    clean['cwd'] = cwd.cwd;
    return undefined;
  },
  (_project, patch, clean) => {
    if (patch.cli === undefined) return undefined;
    const cli = normalizeTrackCli(patch.cli);
    if (cli.error) return cli.error;
    clean['cli'] = cli.cli;
    return undefined;
  },
  (_project, patch, clean) => {
    if (patch.status === undefined) return undefined;
    if (typeof patch.status !== 'string' || !PROJECT_STATUSES.has(patch.status)) return `Unknown status: ${shown(patch.status)}`;
    clean['status'] = patch.status;
    return undefined;
  },
];

export function updateTrack(id: string, patch?: TrackPatch | null) {
  const track = state.db.getTrack(id);
  if (!track) return { error: 'Track not found' };
  const project = state.db.getProject(track.projectId);
  if (!project) return { error: 'Project not found' };
  const given = patch ?? {};
  const clean: Patch = {};
  for (const step of TRACK_STEPS) {
    const error = step(project, given, clean);
    if (error !== undefined) return { error };
  }
  if (given.sortOrder !== undefined) clean['sortOrder'] = Number(given.sortOrder) || 0;
  if (!Object.keys(clean).length) return { ok: true, track: trackNode(track) };
  state.db.updateTrack(id, clean);
  state.db.updateProject(track.projectId, { modified: new Date().toISOString() });
  state.notifyRendererProjectsChanged();
  return { ok: true, track: trackNode(present(state.db.getTrack(id), 'updated track')) };
}

/** Sessions keep their project and a snapshot of the deleted track's name. */
export function deleteTrack(id: string, { archiveSessions = false }: { archiveSessions?: boolean } = {}) {
  const track = state.db.getTrack(id);
  if (!track) return { error: 'Track not found' };
  const sessionIds = (state.db.deleteTrack(id, { archiveSessions }) as string[] | undefined) || [];
  state.db.updateProject(track.projectId, { modified: new Date().toISOString() });
  state.notifyRendererProjectsChanged();
  return { ok: true, projectId: track.projectId, formerTrackName: track.name, sessionIds };
}
