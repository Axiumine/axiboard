// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app watches on the disk for its sessions: a session's new id (session-transitions.ts),
// Claude's projects folders, one for each account (app/projects-watcher.ts), the sessions started
// under a temporary id (app/pending-launch.ts) and each other CLI's sessions folder
// (app/harness-watchers.ts). Moved from main.ts unchanged. The vm tests run the lines of these
// functions as they are (testing/), with main's values as globals.

import fs from 'fs';
import path from 'path';
import { rekeyMcpServer } from '../mcp-bridge';
import * as sessionTransitions from '../session-transitions';
import { createHarnessWatchers } from './harness-watchers';
import { watchLateHarnesses } from './late-harness-watch';
import { createPendingLaunch } from './pending-launch';
import { createProjectsWatcher } from './projects-watcher';
import type { WatchHost } from './watch-types';

function bootTransitions({ PROJECTS_DIR, activeSessions, log, copySessionAssignment, rekeySessionLaunch }: WatchHost) {
  // Session transitions → session-transitions.js
  sessionTransitions.init({ PROJECTS_DIR, activeSessions, log, rekeyMcpServer, copySessionAssignment, rekeySessionLaunch });
  const { detectSessionTransitions, claimSessionId, isSessionIdClaimed } = sessionTransitions;
  return { detectSessionTransitions, claimSessionId, isSessionIdClaimed };
}

type Transitions = ReturnType<typeof bootTransitions>;
type Pending = ReturnType<typeof createPendingLaunch>;

function bootProjectsWatcher(host: WatchHost, { detectSessionTransitions }: Transitions, { hasPendingLaunches, resolvePendingLaunches }: Pick<Pending, 'hasPendingLaunches' | 'resolvePendingLaunches'>) {
  const { PROJECTS_DIR, DEFAULT_HARNESS, harnessEnabled, claudeHarness, refreshFolder, notifyRendererProjectsChanged, claudeAccounts } = host;
  // --- fs.watch on projects directory ---
  let projectsWatchers: import('fs').FSWatcher[] = [];

  // Claude's projects folders, one for each account, watched
  // (app/projects-watcher.ts). main.ts's state is read when it starts, on each
  // event and when the changes are flushed, and each watcher is handed back.
  const projectsWatching = createProjectsWatcher(() => ({
    fs,
    path,
    PROJECTS_DIR,
    DEFAULT_HARNESS,
    harnessEnabled,
    claudeHarness,
    hasPendingLaunches,
    resolvePendingLaunches,
    detectSessionTransitions,
    refreshFolder,
    notifyRendererProjectsChanged,
    setTimeout,
    clearTimeout,
    console,
    claudeRoots: () => claudeAccounts.projectsRoots().map(({ root }) => root),
    setProjectsWatcher: (watcher: import('fs').FSWatcher) => {
      projectsWatchers.push(watcher);
    },
  }));
  function startProjectsWatcher() {
    projectsWatching.startProjectsWatcher();
  }
  function stopProjectsWatcher() {
    for (const watcher of projectsWatchers) {
      try {
        watcher.close();
      } catch {
        /* it is closed already */
      }
    }
    projectsWatchers = [];
  }
  function restartProjectsWatcher() {
    stopProjectsWatcher();
    startProjectsWatcher();
  }
  return { startProjectsWatcher, stopProjectsWatcher, restartProjectsWatcher };
}

function bootPendingLaunches(host: WatchHost, { claimSessionId, isSessionIdClaimed }: Transitions) {
  const { activeSessions, getHarness, DEFAULT_HARNESS, PROJECTS_DIR, log, emit, dbModule, moveSessionAssignment, rekeyPlanLinks } = host;
  // Pending launches (app/pending-launch.ts): a session started under a temporary
  // id gets its real one when its transcript turns up. main.ts's state is read when they run.
  const pendingLaunch = createPendingLaunch(() => ({
    activeSessions,
    getHarness,
    DEFAULT_HARNESS,
    PROJECTS_DIR,
    fs,
    path,
    log,
    emit,
    dbModule,
    claimSessionId,
    isSessionIdClaimed,
    rekeyMcpServer,
    moveSessionAssignment,
    rekeyPlanLinks,
  }));
  const { resolvePendingLaunches, sweepPendingLaunches, pendingLaunchTags, hasPendingLaunches } = pendingLaunch;
  return { resolvePendingLaunches, sweepPendingLaunches, pendingLaunchTags, hasPendingLaunches };
}

// Separate from the projects watcher because the path shape is different: a Claude event names
// <project-folder>/<file>, a codex event names <YYYY>/<MM>/<DD>/<file>. Both end up calling
// refreshFolder with a folder key. The watchers read main.ts's state when they start, on each
// event and when a pass runs.
function bootHarnessWatchers(host: WatchHost, { resolvePendingLaunches, pendingLaunchTags, hasPendingLaunches }: ReturnType<typeof bootPendingLaunches>) {
  const { availableHarnesses, harnessEnabled, getHarnessForFolder, sessionCache, refreshFolder, refreshHarnessTitles, notifyRendererProjectsChanged, opencodeTools, log, allHarnesses, emit } = host;
  return watchLateHarnesses(createHarnessWatchers, () => ({
    fs,
    path,
    availableHarnesses,
    harnessEnabled,
    getHarnessForFolder,
    hasPendingLaunches,
    resolvePendingLaunches,
    pendingLaunchTags,
    sessionCache,
    refreshFolder,
    refreshHarnessTitles,
    notifyRendererProjectsChanged,
    opencodeTools,
    log,
    setTimeout,
    clearTimeout,
    allHarnesses,
    emit,
  }));
}

export function bootWatching(host: WatchHost) {
  const transitions = bootTransitions(host);
  const pending = bootPendingLaunches(host, transitions);
  const projectsWatching = bootProjectsWatcher(host, transitions, pending);
  return { ...transitions, ...projectsWatching, ...pending, ...bootHarnessWatchers(host, pending) };
}
