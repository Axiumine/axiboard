// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Show a track's sessions, or a session, in the sidebar's drawers (legacy projects-view.js: the end
// of the track cards, showTrackInDrawer ... trackGroupIndex).
import { isSetAside } from '../../state/session-later';
import { LATER_FOLDER, PANE_GROUP_LIMIT } from '../projects/drawers-model';
import { foldSplit } from '../projects/split-folds';
import { listShows } from '../projects/split-groups';
import type { SplitGroup } from '../projects/split-groups';
import type { PSession } from '../projects/types';
import { call, state } from './shell-page';
import { own } from './shell-calls';
import { asSession, ui } from './shell-state';
import type { ShellProject } from './shell-state';
import { byIdInPage } from '../sidebar/owner-document';
import { sessionMap } from '../../app/shell/state';
import type { AppSession } from '../../app/shell/state';

/**
 * Show a track's full session list: the project's drawer in the sidebar,
 * grouped by track, with that track's list expanded. Asking for the list is
 * the one thing besides the chevron that opens a drawer.
 */
export function showTrackInDrawer(project: ShellProject, key: string): void {
  ui().trackByProject[project.id] = key;
  ui().expandedLists[`${project.id}:track:${key}`] = true;
  ui().expandedProjects[project.id] = true;
  call.saveProjectsUi();
  call.setSessionGroupMode('track');
  call.renderProjectList();
  call.refreshProjectDrawer(project.id);
  const drawer = byIdInPage('proj-drawer-' + project.id);
  const head = drawer && [...drawer.querySelectorAll('.pane-sec')][own.trackGroupIndex(project, key)];
  (head || drawer)?.scrollIntoView({ block: 'nearest' });
}

/** Opens what hides a session's row in the list that has it: the "+ N more" of list `key` when the session is past `limit`, and the folded group of its page. */
function uncover(list: { sessions: PSession[]; splits?: SplitGroup[] }, sessionId: string, limit: number, key: string): void {
  if (!listShows(list, limit, (s) => call.sessionEventTime(s), sessionId)) ui().expandedLists[key] = true;
  const page = list.splits?.find((split) => split.sessions.some((s) => s.sessionId === sessionId));
  if (page) foldSplit(page.id, false);
}

/** Open a project's drawer, and in it what hides the session's row. */
function openInProject(project: ShellProject, sessionId: string): void {
  ui().expandedProjects[project.id] = true;
  const mode = call.paneGroupMode(project);
  const limit = mode === 'track' ? state.visibleSessionCount() : PANE_GROUP_LIMIT;
  const group = call.groupSessions(project, mode).find((g) => g.sessions.some((s) => s.sessionId === sessionId));
  if (group) uncover(group, sessionId, group.unlimited ? Infinity : limit, `${project.id}:${mode}:${group.key}`);
}

/** Open the "No project" drawer, and in it the session's folder. */
function openOutsideProjects(session: AppSession, sessionId: string): void {
  ui().otherOpen = true;
  const ownPath = typeof session.projectPath === 'string' ? session.projectPath : undefined;
  const projectPath = isSetAside({ sessionId }) ? LATER_FOLDER.projectPath : ownPath;
  if (projectPath) ui().otherFolders[projectPath] = true;
  const folder = call.sessionsWithoutProject().find((g) => g.folder.projectPath === projectPath);
  if (folder?.sessions.some((s) => s.sessionId === sessionId)) uncover(folder, sessionId, state.visibleSessionCount(), `other:${projectPath}`);
}

/**
 * Open the drawer that holds a session and bring its row into sight: when the
 * app starts again on the session that was open, the sidebar shows it at a
 * glance instead of only marking its project. A long group's "+ N more" opens
 * too when the session is past it, and so does the folded group of its page; outside every project, the "No project"
 * drawer and the session's folder open.
 */
export function revealSessionInProjects(sessionId: string): boolean {
  const session = sessionMap().get(sessionId);
  const projectsContent = state.projectsContent();
  if (!session || !projectsContent) return false;
  const found = call.projectForSession(asSession(session));
  if (found) openInProject(found.project, sessionId);
  else openOutsideProjects(session, sessionId);
  call.saveProjectsUi();
  call.renderProjectList();
  if (found) call.refreshProjectDrawer(found.project.id);
  else call.refreshProjectDrawers();
  const row = projectsContent.querySelector(`.pane-session[data-session-id="${CSS.escape(sessionId)}"]`);
  row?.scrollIntoView({ block: 'nearest' });
  return !!row;
}

/** Where a track's group sits in the drawer's Track view: tracks in order, then General. */
export function trackGroupIndex(project: ShellProject, key: string): number {
  return call.groupSessions(project, 'track').findIndex((group) => group.key === key);
}
