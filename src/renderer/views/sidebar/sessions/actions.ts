// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the buttons of the Sessions tab's list do (legacy sidebar.js): archive a folder's, a group's or
// the older sessions, hide a worktree, pin a session. Each reads the page's state when it runs and
// goes through the page's functions by name, as the handlers did.
import { confirmOnTarget } from '../../../ui/overlay-target';
import { shortProjectPath } from '../../../ui/utils';
import type { SidebarSession } from '../types';
import { env } from './env';

/**
 * "Archive all sessions" of a folder (its header in the Sessions list, its group in the Session
 * Overview): after a confirmation, each of its sessions not archived yet is archived, a running one
 * stopped first. `sessions` are the ones to go through; the Sessions list passes the ones it shows,
 * and without them they are all the folder's. Resolves to true once they are archived, false when
 * there was none or the answer was no.
 */
export async function archiveFolderSessions(projectPath: string, sessions: SidebarSession[] | null = null): Promise<boolean> {
  const folder = sessions ? null : [...env.cachedAllProjects, ...env.cachedProjects].find(p => p.projectPath === projectPath);
  const toArchive = (sessions || folder?.sessions || []).filter(s => !s.archived);
  if (toArchive.length === 0) return false;
  const shortName = shortProjectPath(projectPath);
  if (!confirmOnTarget(`Archive all ${toArchive.length} session${toArchive.length > 1 ? 's' : ''} in ${shortName}?`)) return false;
  for (const s of toArchive) {
    if (env.activePtyIds.has(s.sessionId)) {
      await window.api.stopSession(s.sessionId);
    }
    await window.api.archiveSession(s.sessionId, 1);
    env.forgetTerminalHistory(s.sessionId);
    s.archived = 1;
  }
  env.pollActiveSessions();
  env.loadProjects();
  return true;
}

/** "Hide worktree": a Claude worktree's folder leaves the lists, after a confirmation. Its session files stay. */
export async function hideWorktree(projectPath: string): Promise<boolean> {
  const name = projectPath.split('/').pop();
  if (!confirmOnTarget(`Hide worktree "${name}"?\n\nSession files are not deleted.`)) return false;
  await window.api.removeProject(projectPath);
  env.loadProjects();
  return true;
}

/** Archive the sessions of a slug group (ids in the order they are on screen), each one not archived yet, a running one stopped first. */
export async function archiveGroupSessions(sessionIds: string[]): Promise<void> {
  for (const sid of sessionIds) {
    const session = env.sessionMap.get(sid);
    if (!session || session.archived) continue;
    if (env.activePtyIds.has(sid)) await window.api.stopSession(sid);
    await window.api.archiveSession(sid, 1);
    env.forgetTerminalHistory(sid);
    session.archived = 1;
  }
  env.pollActiveSessions();
  env.loadProjects();
}

/** Archive the older sessions of a list (ids in the order they are on screen), after a confirmation. */
export async function archiveOlderSessions(sessionIds: string[]): Promise<void> {
  const sessions = sessionIds
    .map(id => env.sessionMap.get(id))
    .filter((session): session is SidebarSession => !!session && !session.archived);
  if (sessions.length === 0) return;
  if (!confirmOnTarget(`Archive all ${sessions.length} older session${sessions.length > 1 ? 's' : ''}?`)) return;
  for (const session of sessions) {
    if (env.activePtyIds.has(session.sessionId)) {
      await window.api.stopSession(session.sessionId);
    }
    await window.api.archiveSession(session.sessionId, 1);
    env.forgetTerminalHistory(session.sessionId);
    session.archived = 1;
  }
  env.pollActiveSessions();
  env.loadProjects();
}

/** Archive or unarchive one session (the row's archive button). */
export async function toggleArchive(session: SidebarSession): Promise<void> {
  const newVal = session.archived ? 0 : 1;
  if (newVal && env.activePtyIds.has(session.sessionId)) {
    await window.api.stopSession(session.sessionId);
    env.pollActiveSessions();
  }
  await window.api.archiveSession(session.sessionId, newVal);
  if (newVal) env.forgetTerminalHistory(session.sessionId);
  session.archived = newVal;
  env.loadProjects();
}

/**
 * Pin or unpin a session from any of its rows: the Sessions tab, a project's drawer, track card or
 * search result. Every view shows the change at once; main tells the phones (projects-changed).
 */
export async function toggleSessionStar(session: SidebarSession): Promise<void> {
  const result = await window.api.toggleStar(session.sessionId) as unknown as boolean | { starred?: boolean; starTint?: number | null } | null;
  // An older main answered with the flag alone.
  const starred = typeof result === 'object' && result ? result.starred : result;
  session.starred = starred ? 1 : 0;
  session.starTint = starred ? ((typeof result === 'object' && result ? result.starTint : undefined) ?? null) : null;
  env.refreshSidebar({ resort: true, reason: 'sessions' });
}

/** Stop a session, or clear a row that never started (the row's stop button). */
export function stopOrDismiss(sessionId: string): void {
  const dismissible = env.isDismissibleSession;
  if (!dismissible) throw new ReferenceError('isDismissibleSession is not defined');
  // Nothing to stop on a session that never started: the same control clears the row instead, which is otherwise unremovable.
  if (dismissible(sessionId)) env.dismissSession(sessionId);
  else env.confirmAndStopSession(sessionId);
}

/** The folder holding a session, for Fork. */
export function folderOfSession(sessionId: string) {
  return [...env.cachedAllProjects, ...env.cachedProjects].find(p => p.sessions.some(s => s.sessionId === sessionId));
}
