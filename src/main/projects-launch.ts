// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session of a project is started with and filed under (projects.ts).

import { isInside, realOrResolved } from './real-path';
import { withoutOtherCheckouts } from './other-checkouts';
import { sessionFiled } from './project-hooks';
import { state } from './projects-state';
import { orNull, shown } from './projects-fs';

/**
 * Extra directories for a session that belongs to a project: the project folder and every attached folder, except
 * the cwd itself and anything already under it, and, for a session in a linked worktree, the other checkouts of its
 * repository. A parent of the cwd (the project folder above a worktree, a repo above a track that starts in one of
 * its subfolders) is added too: the CLI only edits under the cwd unless told otherwise, and the plan and todos live
 * in the project folder. Claude loads CLAUDE.md from added directories when
 * CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD is set, so a session started in a repo still gets the brief and a
 * session started in the project folder sees each repo's instructions.
 */
export function launchContext(projectId: string, cwd?: string | null) {
  const project = state.db.getProject(projectId);
  if (!project) return null;
  const real = realOrResolved(cwd || project.root);
  const folders = state.db.listProjectFolders(projectId);
  const candidates = [
    project.root,
    ...withoutOtherCheckouts(
      real,
      folders.map((f) => f.path),
    ),
  ];
  const addDirs: string[] = [];
  for (const p of candidates) {
    const realP = realOrResolved(p);
    if (realP === real || isInside(realP, real)) continue;
    if (!addDirs.includes(p)) addDirs.push(p);
  }
  // Starting inside a project worktree: the caller must not ask the CLI for
  // another worktree on top of it.
  const worktree = folders.some((f) => f.mode === 'worktree' && isInside(real, realOrResolved(f.path)));
  return {
    addDirs,
    env: addDirs.length ? { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' } : {},
    worktree,
  };
}

/** The Claude account chosen for the project's sessions and terminals, or null (local.sh and the shell decide). */
export function claudeAccountOf(projectId: string): string | null {
  return state.db.getProject(projectId)?.claudeConfigDir || null;
}

/** addDirs travels as a comma-separated string (see harnesses buildLaunchArgs). */
export function mergeAddDirs(existing: unknown, extra?: string[] | null): string {
  const list = shown(existing || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const dir of extra || []) if (!list.includes(dir)) list.push(dir);
  return list.join(',');
}

/** Explicitly file a session. projectId null clears both ids. */
export function assignSession(sessionId: string | null | undefined, projectId?: string | null, trackId?: string | null) {
  if (!sessionId) return { error: 'Session id is required' };
  if (!projectId) {
    state.db.setSessionAssignment(sessionId, null, null);
    state.notifyRendererProjectsChanged();
    return { ok: true };
  }
  if (!state.db.getProject(projectId)) return { error: 'Project not found' };
  let cleanTrack: string | null = null;
  if (trackId) {
    const track = state.db.getTrack(trackId);
    if (!track || track.projectId !== projectId) return { error: 'Track not found in that project' };
    cleanTrack = trackId;
  }
  state.db.setSessionAssignment(sessionId, projectId, cleanTrack);
  sessionFiled();
  state.notifyRendererProjectsChanged();
  return { ok: true };
}

/**
 * Called from open-terminal for a brand-new session whose launch options carry
 * a projectId. Returns the assignment that was recorded, or null.
 */
export function recordLaunchAssignment(sessionId: string, options?: { projectId?: string | null; trackId?: string | null } | null) {
  const projectId = options?.projectId;
  if (!projectId || !state.db.getProject(projectId)) return null;
  let trackId: string | null = orNull(options.trackId);
  if (trackId) {
    const track = state.db.getTrack(trackId);
    if (!track || track.projectId !== projectId) trackId = null;
  }
  state.db.setSessionAssignment(sessionId, projectId, trackId);
  return { projectId, trackId };
}

/**
 * Called from open-terminal for a brand-new session that a session launched
 * (the options' `launch`, set only by code in the main process). A squad's
 * first session has a squad but no parent, so any one value is enough.
 * Returns whether something was recorded.
 */
export function recordSessionLaunch(sessionId: string | null | undefined, launch?: { launchedBy?: string | null; squadId?: string | null; squadName?: string | null } | null): boolean {
  if (!sessionId) return false;
  const launchedBy = orNull(launch?.launchedBy);
  const squadId = orNull(launch?.squadId);
  const squadName = orNull(launch?.squadName);
  if (!launchedBy && !squadId && !squadName) return false;
  state.db.setSessionLaunch(sessionId, { launchedBy, squadId, squadName });
  return true;
}
