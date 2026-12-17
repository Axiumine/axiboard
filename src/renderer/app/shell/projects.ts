// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project lists of the sidebar: dedup of sessions across the caches, the
// raw terminals saved in localStorage (their rows and their processes), and
// loadProjects, which reloads every cache from main and re-injects what is
// still pending.
//
// Was legacy app.js lines 1011-1161 (R22a). app.js's state (the caches,
// pendingSessions, openSessions, the shared session map, loadingStatus) is
// state.ts's; the other modules' functions are imported (R23c).
// injectPendingIntoTree, dedupTree and treeTaskPaths are the project helpers'
// (projectHelpers()); openRawTerminalSession is the launch dialogs' (its chain,
// which a session window wraps).
import type { AppProject, AppProjectTree, AppSession, PendingSession } from './state';
import { app, el, openSessions, pendingSessions, sessionMap } from './state';
import { persistTerminalSession, persistedTerminalSessions } from '../../terminal/terminal-manager';
import { encodeProjectPath } from '../../ui/utils';
import { hydrateProjectTasks } from '../../views/task-runner/task-runner';
import { loadSchedules } from '../../views/schedules/schedules-model';
import { pollActiveSessions } from './running';
import { refreshSidebar } from './sidebar-controls';
import { renderDefaultStatus } from './status-bar';
import { openRawTerminalSession } from '../../views/dialogs/session-launch';
import { projectHelpers } from '../../views/projects/helpers-island';
import { stepAsync } from '../step';


/** A saved raw terminal row (the fields this module reads). */
type SavedTerminal = AppSession & { projectPath: string };

const injectPendingIntoTree = (session: AppSession): void => projectHelpers().injectPendingIntoTree(session);
const dedupTree = (tree: AppProjectTree): void => projectHelpers().dedupTree(tree as never);
const treeTaskPaths = (tree: AppProjectTree): unknown => projectHelpers().treeTaskPaths(tree as never);

export function dedup(projects: AppProject[]): void {
  const map = sessionMap();
  for (const p of projects) {
    for (let i = 0; i < p.sessions.length; i++) {
      const s = p.sessions[i];
      if (map.has(s.sessionId)) {
        Object.assign(map.get(s.sessionId)!, s);
        p.sessions[i] = map.get(s.sessionId)!;
      } else {
        map.set(s.sessionId, s);
      }
    }
  }
}

/**
 * Raw terminals have no transcript/database row. Recreate their renderer rows
 * from localStorage before the sidebar/project panes render after a restart.
 */
export function injectPersistedTerminalRows(): void {
  for (const saved of persistedTerminalSessions()) {
    if (pendingSessions.has(saved.sessionId)) continue;
    const session = (sessionMap().get(saved.sessionId) || saved) as SavedTerminal;
    Object.assign(session, saved);
    sessionMap().set(session.sessionId, session);
    const folder = encodeProjectPath(session.projectPath);
    pendingSessions.set(session.sessionId, {
      session,
      projectPath: session.projectPath,
      folder,
      restored: true,
    } as PendingSession);
    for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
      let proj = projList.find(p => p.projectPath === session.projectPath);
      if (!proj) {
        proj = { folder, projectPath: session.projectPath, sessions: [] };
        projList.unshift(proj);
      }
      if (!proj.sessions.some(item => item.sessionId === session.sessionId)) proj.sessions.unshift(session);
    }
    injectPendingIntoTree(session);
  }
}

/** Reopen every saved raw terminal as a fresh shell, initially hidden. One that cannot be opened is reported and leaves the others be. */
export async function restorePersistedTerminalProcesses(): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const saved of persistedTerminalSessions()) {
    if (openSessions.has(saved.sessionId)) continue;
    const session = (sessionMap().get(saved.sessionId) || saved) as AppSession;
    jobs.push(stepAsync(`restore terminal ${saved.sessionId}`, () => openRawTerminalSession(session as never, { show: false })));
  }
  if (jobs.length) {
    await Promise.all(jobs);
    await pollActiveSessions();
  }
}

export async function loadProjects({ resort = false, reason = 'project' }: { resort?: boolean; reason?: string } = {}): Promise<void> {
  const wasEmpty = app.cachedProjects.length === 0;
  if (wasEmpty) {
    el('loadingStatus').textContent = 'Loading\u2026';
    el('loadingStatus').className = 'active';
    el('loadingStatus').style.display = '';
  }
  const [defaultProjects, allProjects, tree, treeAll] = (await Promise.all([
    window.api.getProjects(false),
    window.api.getProjects(true),
    window.api.getProjectTree(false).catch(() => ({ projects: [] })),
    window.api.getProjectTree(true).catch(() => ({ projects: [] })),
    // Scheduled tasks ride along: the folder clocks and session chips read them.
    loadSchedules(),
  ])) as [AppProject[], AppProject[], AppProjectTree | null, AppProjectTree | null, unknown];
  app.cachedProjects = defaultProjects;
  app.cachedAllProjects = allProjects;
  app.cachedProjectTree = tree || { projects: [] };
  app.cachedProjectTreeAll = treeAll || { projects: [] };
  el('loadingStatus').style.display = 'none';
  el('loadingStatus').className = '';
  dedup(app.cachedProjects);
  dedup(app.cachedAllProjects);
  dedupTree(app.cachedProjectTree);
  dedupTree(app.cachedProjectTreeAll);

  // Reconcile pending sessions: remove ones that now have real data
  for (const [sid, pending] of [...pendingSessions]) {
    const realExists = allProjects.some(p => p.sessions.some(s => s.sessionId === sid));
    if (realExists) {
      pendingSessions.delete(sid);
    } else {
      // Still pending — re-inject into cached data
      for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
        let proj = projList.find(p => p.projectPath === pending.projectPath);
        if (!proj) {
          // Project not in list (no other sessions) — create a synthetic entry
          proj = { folder: pending.folder, projectPath: pending.projectPath, sessions: [] };
          projList.unshift(proj);
        }
        if (!proj.sessions.some(s => s.sessionId === sid)) {
          proj.sessions.unshift(pending.session);
        }
      }
      injectPendingIntoTree(pending.session);
    }
  }

  // Track active plain terminals in pendingSessions/sessionMap (data now comes from backend)
  try {
    const activeTerminals = (await window.api.getActiveTerminals()) as {
      sessionId: string;
      projectPath: string;
      projectId?: unknown;
      trackId?: unknown;
    }[];
    for (const { sessionId, projectPath, projectId, trackId } of activeTerminals) {
      if (pendingSessions.has(sessionId)) continue; // already tracked
      const folder = encodeProjectPath(projectPath);
      // Find the session object already injected by the backend
      let session: AppSession | undefined;
      for (const proj of app.cachedAllProjects) {
        session = proj.sessions.find(s => s.sessionId === sessionId);
        if (session) break;
      }
      if (!session) continue;
      // An attached folder can sit outside the project's root, so cwd alone is
      // not enough to restore where this ephemeral terminal belongs.
      if (projectId) session.projectId = projectId;
      if (trackId) session.trackId = trackId;
      // Also adopts terminals that were already running when this persistence
      // feature was introduced; the next restart should retain them too.
      persistTerminalSession(session);
      pendingSessions.set(sessionId, { session, projectPath, folder });
      sessionMap().set(sessionId, session);
    }
  } catch {}

  // A full app exit kills raw PTYs, so the main-process active list is empty on
  // the next launch. Their durable descriptors still put them back in the same
  // project/track and starting folder.
  injectPersistedTerminalRows();

  // Project roots and attached folders get their tasks too, even with no
  // sessions of their own, so a project's task menu is complete.
  await hydrateProjectTasks([app.cachedProjects, app.cachedAllProjects], treeTaskPaths(app.cachedProjectTreeAll) as string[] | undefined);
  await pollActiveSessions();
  refreshSidebar({ resort, reason });
  renderDefaultStatus();
}

// Sidebar rendering (slugId, folderId, buildSlugGroup, renderProjects,
// rebindSidebarEvents, buildSessionItem, startRename) → sidebar.js

/** This module's functions by name, for the tests' page globals (testing/page-names/app/shell/install.ts); nothing publishes them in the app. */
export const globals = {
  dedup, restorePersistedTerminalProcesses, loadProjects,
};

/**
 * Runs the statements of app.js's lines 1011-1161 that are not declarations:
 * none (the shared session map is sessionMap of state.ts).
 */
export function startProjects(): void {}
