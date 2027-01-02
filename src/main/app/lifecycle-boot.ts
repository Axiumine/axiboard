// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's life: what runs in the background (the scheduled tasks' clock, the software factory,
// the merge queue, a project's Overview), the start in order once Electron is ready, and the quit,
// each step on its own. Moved from main.ts unchanged. The vm tests run the lines of these
// functions as they are (testing/), with main's values as globals.

import { app, clipboard, dialog, Menu, protocol, session as electronSession, shell } from 'electron';
import type { Event as ElectronEvent } from 'electron';
import { messageIn } from '../../common/unknown-values';
import { reconcileMcpServers, shutdownAll as shutdownAllMcp } from '../mcp-bridge';
import { handlePreviewAssetRequest, PREVIEW_SCHEME } from '../preview-assets';
import { stopUsage } from '../usage-source';
import { showWindow } from '../window-lifecycle';
import { createOverview } from './overview-wiring';
import { createDocuments } from './documents-wiring';
import { createWorkboard } from './workboard-wiring';
import { watchPages } from './page-crash';
import { createSchedules } from './schedule-wiring';
import { applyStartTheme } from './start-theme';
import { runStartup, runSteps } from './steps';
import type { Step } from './steps';
import type { LifecycleHost } from './lifecycle-types';

function bootLaunchSteps(host: LifecycleHost) {
  const { state, startTerminalEngine, launchHelpers, log, projects, scanSchedules, knowledge, sessionTools } = host;
  function startTerminals() {
    state.sessionsReady = startTerminalEngine();
    // Once the kept sessions are picked up, the bridge's servers of sessions that ended go, and so do the launches of sessions with no process left.
    // (An engine that does not start says so where it starts.)
    void state.sessionsReady.then(
      () => {
        launchHelpers.settleLaunches(state.keptSessionIds);
        return reconcileMcpServers().catch((err: unknown) => log.error('[ide-bridge] could not reconcile', err));
      },
      () => {},
    );
    // Who waited for something else when the app closed goes on waiting, or is finished (session-awaiting.ts).
    void state.sessionsReady
      .catch(() => {})
      .then(() => {
        sessionTools.awaitings.restore();
      })
      .catch((err: unknown) => log.error('[sessions] those that were waiting could not be picked up', err));
  }
  function importLegacySchedules() {
    try {
      const imported = projects.importLegacySchedules(scanSchedules(log));
      if (imported) log.info(`[schedule] Imported ${imported} schedule file(s) as folder schedules`);
    } catch (err) {
      log.error('[schedule] legacy import failed', err);
    }
  }
  /** Graphs nothing uses any more (a worktree that left while CBM was away), once the app has settled. */
  function sweepCodeGraphsLater() {
    setTimeout(() => {
      knowledge.sweepOrphans().catch((err: unknown) => log.warn('[knowledge] sweep failed', messageIn(err)));
      knowledge.applyConfigDefaults().catch((err: unknown) => log.warn('[knowledge] could not apply the CBM defaults', messageIn(err)));
      // One file, one graph: the folders inside others leave their graphs; then the project folders are read again.
      void knowledge
        .reconcileExclusions()
        .catch((err: unknown) => log.warn('[knowledge] exclusions', messageIn(err)))
        .then(() => knowledge.refreshProjectFolders());
    }, 30_000).unref();
  }
  return { startTerminals, importLegacySchedules, sweepCodeGraphsLater };
}

// The scheduled tasks: their clock and the checks of their conditions (app/schedule-wiring.ts).
function bootScheduleClock(host: LifecycleHost) {
  const { activeSessions, addSink, dbModule, activity, emit, log, cleanPtyEnv, state, notifyRendererProjectsChanged, userNotifications } = host;
  return createSchedules({
    activeSessions,
    addSink,
    db: dbModule,
    projects: activity.scheduling,
    effectiveSettings: host.effectiveSettings,
    emit,
    log,
    env: cleanPtyEnv,
    windowReady: () => !!state.mainWindow && !state.mainWindow.isDestroyed(),
    notify: () => notifyRendererProjectsChanged(),
    notifications: userNotifications,
  });
}

// The software factory and the merge queue (app/factory-wiring.ts, app/merge-queue-wiring.ts): started with the app, stopped when it quits.
function bootFactory(host: LifecycleHost) {
  const { ipcMain, dbModule, projects, emit, log, sessionTools, claudeAccounts, addSink, guarded, userNotifications, sessionLauncher } = host;
  const { shellTools, cleanPtyEnv, isTokenVar, getSetting, setSetting, cbmClient, knowledge, createMergeQueue, createFactory } = host;
  const mergeQueue = createMergeQueue({ ipcMain, db: dbModule, projects, emit, log, sessions: sessionTools, claudeAccounts });
  const factory = createFactory(ipcMain, {
    dataDir: dbModule.DATA_DIR,
    db: dbModule.database,
    listProjects: () => dbModule.listProjects(),
    log,
    emit,
    addSink,
    wrappers: { guarded },
    projects,
    claudeAccounts,
    notifications: userNotifications,
    sessionLauncher,
    shell: shellTools,
    cleanPtyEnv,
    isTokenVar,
    getSetting,
    setSetting,
    cbm: cbmClient,
    knowledge,
    queue: mergeQueue.factoryQueue(),
  });
  return { mergeQueue, factory };
}

// A project's Overview (app/overview-wiring.ts).
function bootOverview({ ipcMain, dbModule, guarded, guardedEvent, emit, addSink, activeSessions, log, activity, claudeAccounts, cleanPtyEnv, harnessEnabled }: LifecycleHost): void {
  createOverview(ipcMain, { db: dbModule, wrappers: { guarded, guardedEvent }, emit, addSink, activeSessions, log, activity: activity.service, claudeAccounts, env: cleanPtyEnv, harnessEnabled });
}

type Steps = ReturnType<typeof bootLaunchSteps>;
type Background = ReturnType<typeof bootFactory> & { scheduleClock: ReturnType<typeof createSchedules> };

// The start's steps up to the main window and the files the app was opened with.
function openingSteps(host: LifecycleHost, { startTerminals }: Steps): Step[] {
  const { log, SettingsModel, getSetting, setSetting, windowTheme, voice, webPage, windowOfPage, state, buildMenu, initializeHiddenProjectTimestamps, startIdeBridge } = host;
  const { sessionTools, createWindow, openLaunchFiles } = host;
  return [
    ['preview pages', () => protocol.handle(PREVIEW_SCHEME, handlePreviewAssetRequest)],
    // A Terminal Theme chosen before the Theme setting covered the terminals becomes the Theme, once (app/start-theme.ts).
    [
      'theme',
      () => {
        applyStartTheme({ SettingsModel, getSetting, setSetting, windowTheme });
      },
    ],
    [
      'microphone',
      () => {
        voice.listening.start();
      },
    ],
    ['web pages', () => webPage.setupWebPages({ app, session: electronSession, shell, clipboard, Menu, log })],
    ['crashes', () => watchPages({ app, dialog, log, windowOf: windowOfPage, isQuitting: () => state.appIsQuitting })],
    ['menu', buildMenu],
    ['hidden project times', initializeHiddenProjectTimestamps],
    // The IDE bridge first: it may have servers of kept sessions, and diffs that wait for them.
    ['IDE bridge', startIdeBridge],
    ['terminals', startTerminals],
    [
      'session control',
      () => {
        state.sessionControlReady = sessionTools.server.start();
      },
    ],
    ['window', createWindow],
    // The files the system opened Axiboard with, in front of the main window.
    ['launch files', openLaunchFiles],
  ];
}

// The start's steps after those: what runs in the background.
function backgroundSteps(host: LifecycleHost, { importLegacySchedules, sweepCodeGraphsLater }: Steps, { scheduleClock, factory, mergeQueue }: Background): Step[] {
  const { state, createWindow, startProjectsWatcher, startHarnessWatchers, knowledge, remoteAccessSettings, startRemoteAccess, searchFtsRecreated, populateCacheViaWorker, appUpdates, maintenance } = host;
  return [
    ['projects watcher', startProjectsWatcher],
    ['harness watchers', startHarnessWatchers],
    // Retry legacy imports each launch; successful files are remembered in
    // the DB, including deleted tasks. Missing folders can be picked up later.
    ['legacy schedules', importLegacySchedules],
    // Then tick once a minute and launch due tasks through the renderer.
    ['schedule clock', scheduleClock.start],
    // Projects with the code graph on refresh it when their repositories move.
    ['code graph', () => knowledge.startWatching()],
    ['code graph sweep', sweepCodeGraphsLater],
    // The remote-access switch stays where it was left.
    ['remote access', () => (remoteAccessSettings().enabled ? startRemoteAccess() : null)],
    // Re-index search if FTS table was recreated (e.g. tokenizer config change)
    [
      'search index',
      () => {
        if (searchFtsRecreated) populateCacheViaWorker();
      },
    ],
    // It looks for a new version after the launch, and every few hours.
    ['updates', () => appUpdates.start()],
    ['factory', factory.start],
    ['merge queue', () => mergeQueue.start()],
    [
      'database',
      () => {
        maintenance.start();
      },
    ],
    // The Dock icon: the main window, also when only a file window is open.
    ['dock icon', () => app.on('activate', () => (!state.mainWindow || state.mainWindow.isDestroyed() ? createWindow() : showWindow(state.mainWindow)))],
  ];
}

function bootReady(host: LifecycleHost, steps: Steps, background: Background) {
  const { log } = host;
  void app.whenReady().then(() => runStartup(log, [...openingSteps(host, steps), ...backgroundSteps(host, steps, background)], 'window'));
}

function bootQuit(host: LifecycleHost, { scheduleClock, factory, mergeQueue }: Background) {
  const { unsavedClose, state, log, freezeOpenWindows, remoteTunnels, voice, remoteServer, sessionTools, installerRunner, knowledge } = host;
  const { cbmClient, lspManager, isKeptRunning, taskManager, stopProjectsWatcher, stopSessions } = host;
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', (event) => {
    // Unsaved text that would be lost is asked about before anything is shut down.
    if (!unsavedClose.mayQuit(event)) return;
    // The renderer persists raw-terminal descriptors and scrollback during its
    // unload. Do not report the shutdown kills as user-initiated terminal exits,
    // or that renderer cleanup would delete the descriptors before restart.
    state.appIsQuitting = true;
    // Each step on its own: one that fails must not leave the sessions running or herdr-core open (app/steps.ts).
    runSteps(log, 'quit', [
      // The windows still open come back at the next start.
      ['open windows', freezeOpenWindows],
      ['phone tunnels', () => remoteTunnels.stop()],
      [
        'microphone',
        () => {
          voice.listening.dispose();
        },
      ],
      ['dictation', () => voice.speech.dispose()],
      ['local model', voice.leaving.begin],
      ['phone server', () => remoteServer.stop()],
      ['session control', () => sessionTools.server.stop()],
      ['installers', () => installerRunner.stopAll()],
      ['usage of the plans', stopUsage],
      ['factory', factory.stop],
      ['merge queue', () => mergeQueue.stop()],
      ['scheduled checks', scheduleClock.stop],
      ['code graph watch', () => knowledge.stopWatching()],
      ['code graph', () => cbmClient.stop()],
      ['language servers', () => lspManager.stopAll()],
      // The IDE servers of the sessions herdr-core keeps running stay in the bridge; the others close.
      ['IDE servers', () => shutdownAllMcp({ keep: (sessionId) => isKeptRunning(sessionId) })],
      ['tasks', () => taskManager.shutdown()],
      ['projects watcher', stopProjectsWatcher],
      ['sessions', stopSessions],
      ['herdr-core', () => state.hcEngine?.close()],
    ]);
  });
}

function bootWillQuit({ voice, log, lspManager, vcs, maintenance, closeDb }: LifecycleHost): void {
  // Close SQLite after all windows are closed to avoid "connection is not open" errors
  app.on('will-quit', (event) =>
    voice.leaving.end(
      event,
      () => {
        runSteps(log, 'quit', [
          // A language server still there after its shutdown and exit messages goes now.
          ['language servers', () => lspManager.killAll()],
          ['Mercurial watches', vcs.stopWatches],
          [
            'database',
            () => {
              maintenance.beforeClosing();
              closeDb();
            },
          ],
        ]);
      },
      () => app.exit(),
    ),
  );
}

// app/entry.ts loads main.ts only once this copy holds the single-instance lock
// (so a second launch, for instance after the AppImage was replaced while the app
// runs, loads nothing: it would otherwise migrate the database under the first,
// whose node-pty sessions it could orphan or kill). The second launch quits at
// once and the first, told of it here, brings its window to the front.
function bootInstance({ state, installerStore, openSecondLaunch }: LifecycleHost): void {
  installerStore.interruptRuns(); // the installs the last app left half done
  // A second launch: the files it names open here (Open with on Windows and
  // Linux); without any, the existing window comes to the front.
  app.on('second-instance', (_event: ElectronEvent, argv: string[], workingDirectory: string) => {
    if (!openSecondLaunch(argv, workingDirectory) && state.mainWindow) showWindow(state.mainWindow);
  });
}

export function bootLifecycle(host: LifecycleHost) {
  bootInstance(host);
  const steps = bootLaunchSteps(host);
  const scheduleClock = bootScheduleClock(host);
  const background = { scheduleClock, ...bootFactory(host) };
  bootOverview(host);
  createDocuments(host.ipcMain, host.dbModule);
  createWorkboard(host.ipcMain, { db: host.dbModule, projects: host.projects, live: host.activeSessions, wrappers: { guarded: host.guarded }, emit: host.emit, addSink: host.addSink });
  bootReady(host, steps, background);
  bootQuit(host, background);
  bootWillQuit(host);
  return { scheduleClock };
}
