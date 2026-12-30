// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process: its startup, in order (app/entry.ts has done the flags, the data folder and the
// lock; then the IPC registry, then everything else), and the state it shares with the IPC domains
// (ipc/*) and the app's parts (app/*), which read it through getters. Modules are imported: they
// load, in the order of the imports, before the first line here runs, and none registers a handler
// as it loads. What stays required is a module that assigns module.exports, which an import cannot
// read (it loads on its line: db.ts opens the database there), and one loaded when it is used.
import os from 'os';
import path from 'path';
import * as electron from 'electron';
import log from 'electron-log';
import * as pty from 'node-pty';
import nacl from 'tweetnacl';
import qrcode from 'qrcode-generator';
import { maybe } from '../common/maybe';
import { watchContextUsage } from './context-usage';
import { createActivitySweeps } from './app/activity-sweeps';
import { createAlertsBoot } from './app/alerts-boot';
import { createClaudeAccountsWiring, createClaudeHome } from './app/claude-accounts-wiring';
import { createCliTools } from './app/cli-tools-wiring';
import { bootData } from './app/data-boot';
import { createFilesBoot } from './app/files-boot';
import { createFolderTrust } from './app/folder-trust';
import { createGuarded } from './app/guarded';
import { createKnowledge } from './app/knowledge-wiring';
import { bootLaunch, createShellSessions } from './app/launch-boot';
import { bootLifecycle } from './app/lifecycle-boot';
import { createLspWiring } from './app/lsp-wiring';
import { createMainState } from './app/main-state';
import { createOwnedSession } from './app/owned-session';
import { createOwnWindows } from './app/own-windows';
import { createPageTools } from './app/page-tools-wiring';
import { createPhoneFileAccess } from './app/phone-files';
import { createPhoneMethods } from './app/phone-methods';
import { createProcessUsage } from './app/process-usage-wiring';
import { createProjectsIpc } from './app/projects-ipc-wiring';
import { createRemoteBoot } from './app/remote-boot';
import { createRepoIpc } from './app/repo-wiring';
import { bootLauncher, bootSessionTools, createStopSessions } from './app/session-boot';
import { bootSessionPty } from './app/session-pty-boot';
import { createSettingsReads, createSettingsWiring } from './app/settings-wiring';
import { createVoiceAndScreen } from './app/voice-boot';
import { bootWatching } from './app/watch-boot';
import { createAppUpdates, createMainWindow, createWindowSinks } from './app/window-boot';
import { createWindowKeeping } from './app/window-keeping';
import { removeSideAnswersHooks } from './claude-hook-settings';
import { claimSessionId } from './session-transitions';
import { sessionBegan } from './low-priority';
import { createMessageSearch } from './message-search';
import { isTestPackage } from './test-package';
import { createMergeQueue } from './app/merge-queue-wiring';
import { getHandler, install as installIpcRegistry } from './ipc-registry';
import { addSink, emit } from './broadcast';
import { createRemoteAuth } from './remote-auth';
import * as webPage from './web-page';
import { sessionStates as statesOf } from './session-states';
import { createTranscriptReads } from './transcript-reads';
import { sideQuestionReader } from './side-questions';
import { applyStatusReport, isOwnStatusReport, markBusy, markIdle } from './cli-state';
import { createTerminalFanout } from './terminal-fanout';
import { createSessionLauncher as launcherOf } from './remote-launch';
import { createSessionControl, STOP_NOT_CONFIRMED } from './session-control';
import { createControlTokens } from './session-control-tokens';
import { createMcpHttpServer, createRpcHandler } from './session-control-mcp';
import { createOpencodeTools } from './opencode-tools';
import { createSquadStore } from './squad-store';
import { createSquadDelivery } from './squad-delivery';
import { startSquad } from './squad-launch';
import { isTokenVar } from './session-mcp-config';
import { createSessionNotices as noticesOf } from './session-notices';
import { createNotifications } from './app/notifications-wiring';
import { createFactory } from './app/factory-wiring';
import { createSessionWindows, registerSessionOwners } from './session-windows';
import { adoptMcpServer, closeMcpServer, detachMcpServer, initIdeBridge, startMcpServer } from './mcp-bridge';
import { createClaudeAccounts } from './claude-accounts';
import { buildPtyEnv } from './pty-env';
import { createHcEngine, hcSessionName, locateHc } from './hc-engine';
import { claudeAccountPrefix, isWslShell, resolveShell, shellProfileChoices, shellProfileIdChoices } from './shell-profiles';
import * as openedFiles from './opened-files';
import { scanClaudeLocal } from './claude-local-commands';
import { scanCodexLocal } from './codex-local-commands';
import { scanOpencodeLocal } from './opencode-local-commands';
import { versionsFor } from './session-version';
import { PREVIEW_SCHEMES } from './preview-assets';
import { keepOneHarnessOn } from './settings-patch';
import * as settingsModel from '../../shared/src/settings-model';
import * as sessionCacheModule from './session-cache';
import * as projectsModule from './projects';
import { SessionIndexer as Indexer } from './session-indexer';
import { isOwner as isProcessOwner } from './remote-process-usage'; // and what of the Task Manager a paired phone may use
import { register as registerSessionsIpc } from './ipc/sessions';
import * as messageWindows from './message-windows';
import { SETTING_DEFAULTS } from './app/setting-defaults';
import { register as registerTerminalsIpc } from './ipc/terminals';
import { createRemoteTerminals } from './app/terminal-io';
import * as sessionConfig from '../../shared/src/session-config';
import { createRemoteTunnels as tunnelsOf } from './remote-tunnels';
import { register as registerSquadsIpc } from './ipc/squads';
import { get as getGenUi, prune as pruneGenUi } from './genui-store';
import { register as registerGenuiIpc } from './ipc/genui';
import { register as registerSquadStart } from './app/squad-start';
import { register as registerTerminalSize } from './app/terminal-size';
import type { AlertValues, CbmClientModule, CbmLocatorModule, LauncherModule, NoticesModule, RegistryModule, ScheduleReaders, StatesModule, WebPagesSetup } from './main-types';
import type { DbModule, ElectronMain, HarnessesModule, KnowledgeModule, MainDb, MainSession, ScheduleRunnerModule, SessionIndexerModule, TunnelsModule } from './main-types';

const { app, BrowserWindow, dialog, ipcMain, protocol, shell, webContents } = electron as ElectronMain;
// Capture every IPC handler as it is registered, so the remote-access server
// can call the same functions. Must run before the first registration below.
installIpcRegistry(ipcMain);
// What the parts below are handed, as they declare it (main-types.d.ts), where the module says it more loosely.
const sessionStates = statesOf as StatesModule['sessionStates'];
const createSessionNotices = noticesOf as NoticesModule['createSessionNotices'];
const createSessionLauncher = launcherOf as LauncherModule['createSessionLauncher'];
const createRemoteTunnels = tunnelsOf as TunnelsModule['createRemoteTunnels'];
const SessionIndexer = Indexer as SessionIndexerModule['SessionIndexer'];
const SettingsModel = settingsModel as AlertValues & typeof settingsModel;
const sessionCache = sessionCacheModule as typeof sessionCacheModule & { buildProjectsFromCache: Parameters<typeof projectsModule.init>[0]['buildProjectsFromCache'] };
const projects = projectsModule as ScheduleReaders & typeof projectsModule;
const lifecyclePages = webPage as WebPagesSetup & typeof webPage;
const transcripts = createTranscriptReads();
watchContextUsage(addSink, () => ({ activeSessions, getCachedSession, getSetting, transcripts, emit, log }));
const { createAlertCentre } = require('./app/session-alert-wiring') as import('./app/session-alert-wiring-types').AlertWiringModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read

// Windows shows an app's notifications under this id (package.json, build.appId).
if (process.platform === 'win32') app.setAppUserModelId('com.axiumine.axiboard');

log.transports.file.level = app.isPackaged ? 'info' : 'debug';
log.transports.console.level = app.isPackaged ? 'info' : 'debug';

try {
  require('electron-reloader')(module, { watchRenderer: true }); // eslint-disable-line @typescript-eslint/no-require-imports -- a development tool a build does not have: loaded here, where its failure is caught
} catch {
  // A build has no reloader.
}

// Clean env for child processes — strips Electron internals that cause nested
// Electron apps (or node-pty inside them) to malfunction, and pins a UTF-8
// LC_CTYPE when the launch environment has no locale. See pty-env.js.
const cleanPtyEnv = buildPtyEnv(process.env);

// What changes while the app runs (app/main-state.ts).
const state = createMainState();

const { scanSchedules } = require('./schedule-runner') as ScheduleRunnerModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
protocol.registerSchemesAsPrivileged(PREVIEW_SCHEMES);

// Active PTY sessions
const activeSessions = new Map<string, MainSession>();
/** A running session that stops with the app; herdr-core keeps the others. */
const stopsWithTheApp = (session: MainSession): boolean => !session.exited && !maybe(session.pty)?.detach;

// --- The app's own updates, from one release to the next (app/window-boot.ts) ---
const appUpdates = createAppUpdates({ state, log, emit, activeSessions, stopsWithTheApp, settle: (install) => unsavedClose.thenInstall(install) });
const dbModule = require('./db') as DbModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const ownDb: MainDb = dbModule;
const { getMeta, getSetting } = dbModule; // as every module they are handed to asks for them
const { toggleStar, setPinnedOrder, setName, setArchived, isCachePopulated, getCachedSessionInfo: getCachedSession } = ownDb;
const { deleteCachedFolder, upsertSearchEntries, updateSearchTitle, deleteSearchFolder, deleteSearchType, searchByType } = ownDb;
const { isSearchIndexPopulated, searchFtsRecreated, setSetting, deleteSetting, copySessionAssignment, moveSessionAssignment, rekeyPlanLinks, rekeySessionLaunch, closeDb } = ownDb;

const { getHarness, DEFAULT_HARNESS, transcriptPath, availableHarnesses, allHarnesses, progressBusyState, harnessForFolder: getHarnessForFolder } = require('./harnesses') as HarnessesModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
// What the settings say of a CLI and of a folder (app/settings-wiring.ts).
const { disabledHarnessIds, harnessEnabled, effectiveSettings } = createSettingsReads({ getSetting, DEFAULT_HARNESS });
const claudeHarness = getHarness(DEFAULT_HARNESS);
const PROJECTS_DIR = claudeHarness.sessionsRoot();
// Claude Code's folders, its accounts (claude-accounts.ts) and its side questions (app/claude-accounts-wiring.ts).
const claudeHome = createClaudeHome({ createClaudeAccounts, sideQuestionReader, getSetting, setSetting, PROJECTS_DIR, sideQuestionsChanged: () => notifyRendererProjectsChanged('sessions') });
const { CLAUDE_DIR, PLANS_DIR, STATS_CACHE_PATH, claudeAccounts, claudePlanDirs, sideQuestions } = claudeHome;
const MAX_BUFFER_SIZE = 256 * 1024;
const ownedSession = createOwnedSession(activeSessions);

// --- What every event does to the windows, the main window and the app menu (app/window-boot.ts) ---
const { pageThrottle, windowTheme } = createWindowSinks({ state, addSink, activeSessions, getSetting, routesAway: (channel, args) => sessionWindows.routesAway(channel, args) });
const { createWindow, buildMenu } = createMainWindow({
  state,
  activeSessions,
  late: () => ({
    ...{ getSetting, setSetting, windowTheme, pageThrottle, sidebarWindow, scheduleClock, remoteServer, unsavedClose, taskManager, sessionWindows, restoreOpenWindows, freezeOpenWindows, emit, log, activeSessions, stoppedSessions },
    ...{ toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows, commandsWindows },
  }),
});

// --- The session cache, the projects and the Git Graph's data (app/data-boot.ts) ---
const { deriveProjectPath } = claudeHarness;

const { sessionIndexer } = bootData({
  ...{ SessionIndexer, sessionCache, projects, dbModule, claudeAccounts, activeSessions, log, emit, PROJECTS_DIR, PLANS_DIR, claudePlanDirs, allHarnesses, onActivity: (progress) => activity.onRead(progress) },
});
const { refreshFolder, reconcileCacheFromFilesystem, buildProjectsFromCache, notifyRendererProjectsChanged, populateCacheViaWorker, refreshHarnessTitles, initializeHiddenProjectTimestamps } = sessionCache;

// --- IPC: projects and tracks (app/projects-ipc-wiring.ts), and Claude Code's trust in their folders (app/folder-trust.ts) ---
const { projectFolderPaths, trustFolders, trustingNewFolders, confirmFolderTrust, renewFolderTrust, claudeConfigFiles } = createFolderTrust({ claudeAccounts, listProjectFolders: (id) => dbModule.listProjectFolders(id), log, dialog });
const { guarded, guardedEvent } = createGuarded(log);
createProjectsIpc(
  ipcMain,
  {
    ...{ activeSessions, buildProjectsFromCache, dbModule, deleteCachedFolder, deleteSearchFolder, deleteSetting, dialog, getSetting, guarded, isCachePopulated, isSearchIndexPopulated, log, notifyRendererProjectsChanged },
    ...{ populateCacheViaWorker, projectFolderPaths, projects, PROJECTS_DIR, reconcileCacheFromFilesystem, refreshFolder, sessionIndexer, setSetting, trustFolders, trustingNewFolders },
  },
  () => ({ mainWindow: state.mainWindow, opencodeTools, hasPendingLaunches: watching.hasPendingLaunches, sweepPendingLaunches: watching.sweepPendingLaunches }),
);

// --- IPC: schedules, Git, Pull Requests, project files and worktrees (app/repo-wiring.ts) ---
const { vcs, createProjectWorktree } = createRepoIpc({ ipcMain, dialog, wrappers: { guarded, guardedEvent }, dbModule, projects, log, emit, getSetting, trustingNewFolders, late: () => ({ mainWindow: state.mainWindow, scheduling: activity.scheduling, testCheck: scheduleClock.testCheck }) });

// --- IPC: Node Knowledge tab (app/knowledge-wiring.ts, codebase-memory-mcp) ---
const knowledge = require('./knowledge') as KnowledgeModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const { cbmClient, configuredCbm } = createKnowledge({
  ...{ ipcMain, dialog, dbModule, log, emit, addSink, knowledge, projects, watchRepo: vcs.watchRepo, cbmLocator: require('./cbm-locator') as CbmLocatorModule }, // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
  ...{ createCbmClient: (require('./cbm-client') as CbmClientModule).createCbmClient, graphOff: (folders, kept) => opencodeTools.graphOff(folders, kept), mainWindow: () => state.mainWindow }, // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
});

// --- The editor's language servers, Format Document and Go to Definition (app/lsp-wiring.ts) ---
const { lspManager } = createLspWiring({ ipcMain, db: dbModule, log, getSetting, projects, wrappers: { guarded, guardedEvent }, late: () => ({ settingsPatcher, knowledge, mainWindow: state.mainWindow, dialog }) });
// The hook of the saved /btw answers, a feature that is gone: taken out of Claude's settings (claude-hook-settings.ts).
removeSideAnswersHooks({ installed: app.isPackaged && !isTestPackage(process.execPath), files: () => claudeAccounts.each((id) => claudeAccounts.settingsFile(id)).map((entry) => entry.path) });

// --- Files and the app's own handlers (app/files-boot.ts) ---
const { readOpenedFilesState, describeOpenedFilesState, saveOpenedFilesState, drafts } = createFilesBoot({
  ...{ ipcMain, dataDir: dbModule.DATA_DIR, emit, log, dialog, mainWindow: () => state.mainWindow, opened: { getSetting, setSetting, emit, deleteSearchType, upsertSearchEntries } },
  state: { appUpdates, CLAUDE_DIR, claudeAccounts, cleanPtyEnv, dbModule, DEFAULT_HARNESS, deriveProjectPath, dialog, getSetting, harnessEnabled, log, PLANS_DIR, projects, PROJECTS_DIR, STATS_CACHE_PATH },
  registerSidebarCounts: (require('./ipc/sidebar-counts') as import('./ipc/sidebar-counts-types').SidebarCountsModule).register, // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
});

// --- IPC: sessions (ipc/sessions.ts) ---
// The search, the previews and the lists of sessions, a session stopped,
// starred, pinned, renamed, read, launched or archived, its state and notices,
// and the session in front. main.ts's state is read through these getters when
// a window or a phone asks.
registerSessionsIpc(ipcMain, {
  get activeSessions() {
    return activeSessions;
  },
  get dbModule() {
    return dbModule;
  },
  get frontSessionId() {
    return state.frontSessionId;
  },
  set frontSessionId(value) {
    state.frontSessionId = value;
  },
  get getCachedSession() {
    return getCachedSession;
  },
  get log() {
    return log;
  },
  get mainWindow() {
    return state.mainWindow;
  },
  get messageWindows() {
    return messageWindows;
  },
  get messageSearch() {
    return messageSearch;
  },
  get processMonitor() {
    return processMonitor;
  },
  get notifyRendererProjectsChanged() {
    return notifyRendererProjectsChanged;
  },
  get opencodeTools() {
    return opencodeTools;
  },
  get searchByType() {
    return searchByType;
  },
  get sessionAlerts() {
    return sessionAlerts;
  },
  get sessionLauncher() {
    return sessionLauncher;
  },
  get sessionNotices() {
    return sessionNotices;
  },
  get sessionsReady() {
    return state.sessionsReady;
  },
  get sessionStates() {
    return sessionStates;
  },
  get setArchived() {
    return setArchived;
  },
  get setName() {
    return setName;
  },
  get sideQuestions() {
    return sideQuestions;
  },
  get setPinnedOrder() {
    return setPinnedOrder;
  },
  get STOP_NOT_CONFIRMED() {
    return STOP_NOT_CONFIRMED;
  },
  get toggleStar() {
    return toggleStar;
  },
  get transcripts() {
    return transcripts;
  },
  get updateSearchTitle() {
    return updateSearchTitle;
  },
});

// The overview's search in messages: the ids of the sessions whose first or
// last `n` messages hold the query (message-windows.js, which reads only the
// sessions the full-text index finds), or any of them (`all`).
const messageSearch = createMessageSearch(() => dbModule.database.name);

// --- IPC: settings, and what follows a CLI switched on or off (app/settings-wiring.ts) ---
const { settingsPatcher } = createSettingsWiring({
  ipcMain,
  state: { allHarnesses, deleteSetting, disabledHarnessIds, effectiveSettings, getHarness, getSetting, shellProfileChoices, keepOneHarnessOn, log, projects, setSetting, SETTING_DEFAULTS, SettingsModel },
  late: () => ({ opencodeTools, terminalEngineStatus: state.terminalEngineStatus }),
  launchableHarnessIds: () =>
    allHarnesses()
      .filter((h) => typeof h.buildLaunchArgs === 'function')
      .map((h) => h.id),
  harness: { stopHarnessWatchers: () => watching.stopHarnessWatchers(), startHarnessWatchers: () => watching.startHarnessWatchers(), restartProjectsWatcher: () => watching.restartProjectsWatcher(), reconcileCacheFromFilesystem, notifyRendererProjectsChanged, emit, log },
  patcher: { getSetting, setSetting, dbModule, webContents, emit, log, lspManager, opencodeTools: { settingsChanged: () => opencodeTools.settingsChanged() }, guardRulesChanged: () => launch.guardRulesChanged(), shellProfileIds: () => shellProfileIdChoices(getSetting('global')) },
});
// A terminal's startup files, and the shell profile a session starts with (app/launch-boot.ts).
const { shellEnvWrapperDir, effectiveShellProfileId } = createShellSessions({ dataDir: dbModule.DATA_DIR, getSetting, defaultProfile: () => SETTING_DEFAULTS.shellProfile });

// --- The command catalog, the prompt improver and the installers (app/cli-tools-wiring.ts) ---
const newOpencodeId = () => getHarness('opencode').newSessionId();
const hideSession = (id: string) => setArchived(id, 1); // of a question that the app itself asks a CLI
const { InstallerStore } = require('./installers/store') as import('./installers/types').InstallerStoreModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const { InstallerRunner } = require('./installers/runner') as import('./installers/types').InstallerRunnerModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const { cliRunContext, installerStore, installerRunner } = createCliTools({
  ...{ ipcMain, dialog, getSetting, setSetting, emit, log, harnessEnabled, DEFAULT_HARNESS, versionsFor, scanClaudeLocal, scanCodexLocal, scanOpencodeLocal, transcriptPath, activeSessions, getCachedSession, claudeAccounts },
  ...{ newOpencodeId, hideSession, database: dbModule.database, InstallerStore, InstallerRunner, installers: require('./installers/ipc') as import('./installers/types').InstallersIpcModule }, // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
  ...{ notify: (sessionId, sent) => userNotifications.send(sessionId, sent), mainWindow: () => state.mainWindow },
  createCliRunContext: (get) => (require('./app/cli-run-context') as import('./app/cli-run-context-types').CliRunContextModule).createCliRunContext(get), // eslint-disable-line @typescript-eslint/no-require-imports -- loaded when it is used, and it assigns module.exports, which an import cannot read
  run: { claudeAccountPrefix, cleanPtyEnv, effectiveShellProfileId, getMeta, isTokenVar, isWslShell, ownedSession, projects, resolveShell, transcripts },
});

// Task processes deliberately live outside activeSessions. A server can be
// stopped, restarted, or reattached without changing an AI session lifecycle.
const { taskManager, processMonitor } = createProcessUsage({
  ...{ ipcMain, dbModule, log, emit, getSetting, cleanPtyEnv, resolveShell, effectiveSettings, projects, activeSessions, ownedSession, cbmClient, knowledge, isProcessOwner, mainWindow: () => state.mainWindow },
  registerGraphUsage: (require('./graph-usage') as import('./graph-usage-types').GraphUsageModule).registerGraphUsage, // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
});

// --- IPC: terminals (ipc/terminals.ts) ---
// The running plain terminals, for the renderer to restore, the terminal
// engine, and what is typed into a session's terminal. main.ts's state is read
// through these getters when a window asks.
registerTerminalsIpc(ipcMain, {
  get activeSessions() {
    return activeSessions;
  },
  get sessionsReady() {
    return state.sessionsReady;
  },
  get squadDelivery() {
    return squadDelivery;
  },
  get terminalEngineStatus() {
    return state.terminalEngineStatus;
  },
});

// --- The Claude accounts (app/claude-accounts-wiring.ts) ---
const { accountWatch } = createClaudeAccountsWiring({
  ...{ ipcMain, claudeAccounts, PROJECTS_DIR, DEFAULT_HARNESS, activeSessions, liveSession: ownedSession, claudeConfigDir: processMonitor.claudeConfigDir, getCachedSession, dbModule, notifyRendererProjectsChanged },
  ...{ restartProjectsWatcher: () => watching.restartProjectsWatcher(), reconcileCacheFromFilesystem, emit, log, frontSessionId: () => state.frontSessionId, mainWindow: () => state.mainWindow, dialog },
});

// --- The windows of their own (app/own-windows.ts) ---
const ownWindows = createOwnWindows({ ipcMain, addSink, getSetting, setSetting, windowTheme, pageThrottle, openedFiles, watchRepo: vcs.watchRepo, mainWindow: () => state.mainWindow, isQuitting: () => state.appIsQuitting, rememberOpenWindows: () => rememberOpenWindows });
const { toolWindows, toolWindowSettings, openToolWindow, bringForward, createPageWindow, sidebarWindow, projectWindows, compareWindows, fileWindows, changesWindows } = ownWindows;
const { viewerFileWindows } = ownWindows.viewerWindows;

// --- Shortcuts, untitled files, files opened from the system and the other small windows (app/page-tools-wiring.ts) ---
const { createShortcuts } = require('./shortcuts-store') as import('./shortcuts-store-types').ShortcutsModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const { UntitledWindows } = require('./app/untitled-window') as import('./app/untitled-types').UntitledWindowsModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const { UnsavedClose } = require('./app/unsaved-close') as import('./app/untitled-types').UnsavedCloseModule; // eslint-disable-line @typescript-eslint/no-require-imports -- it assigns module.exports, which an import cannot read
const { places, isPlace, unsavedClose, openLaunchFiles, openSecondLaunch, windowOfPage, webWindows, commandsWindows, insertInChat, promptImproverWindows } = createPageTools({
  ...{ ipcMain, dialog, addSink, getSetting, setSetting, drafts, webPage, windows: ownWindows, openedFiles, readOpenedFilesState, saveOpenedFilesState, emit, log, createShortcuts, UntitledWindows, UnsavedClose },
  ...{ createCommandsWindow: (...args) => require('./app/commands-window').createCommandsWindow(...args), mainWindow: () => state.mainWindow, projectsRoot: () => projects.projectsRoot() }, // eslint-disable-line @typescript-eslint/no-require-imports -- loaded when it is used, and it assigns module.exports, which an import cannot read
  stay: () => {
    state.appIsQuitting = false;
    appUpdates.installStopped();
  },
  ...{ toolWindowKindOf: (page) => windowPin.toolWindowKindOf(page), sessionWindows: () => sessionWindows },
});

// --- Which windows open again, their pin and their handlers (app/window-keeping.ts) ---
const { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows, windowPin } = createWindowKeeping({ ipcMain, getSetting, setSetting, dbModule, log, mainWindow: () => state.mainWindow, sessionWindows: () => sessionWindows, windows: ownWindows, webWindows, commandsWindows });

// --- Remote terminals and launches ---
const terminalFanout = createTerminalFanout();
// A live session by its id, and its PTY's size as a phone fits it and gives it
// back (app/terminal-io.ts). main.ts's state is read when they run.
const { liveSession, resizeForRemote, releaseRemoteFit } = createRemoteTerminals(() => ({ activeSessions, terminalFanout }));

// --- Who hears of a session: its notices, its own window and its alerts (app/alerts-boot.ts) ---
const desktopName = os.hostname().replace(/\.local$/, '');
const { sessionNotices, sessionWindows, phoneNotificationMethods, agentSends, sessionAlerts, userNotifications, isLooking } = createAlertsBoot({
  ...{ ipcMain, createSessionNotices, createSessionWindows, registerSessionOwners, createNotifications, createAlertCentre, emit, addSink, log, createPageWindow, bringForward, activeSessions, mainWindow: () => state.mainWindow },
  ...{ isQuitting: () => state.appIsQuitting, rememberOpenWindows: () => rememberOpenWindows(), database: dbModule.database, sentDir: path.join(dbModule.DATA_DIR, 'sent'), desktopName },
  ...{ remote: () => ({ auth: remoteAuth, server: remoteServer }), transcripts, getHarness, store: dbModule, settings: () => SettingsModel.effectiveGlobalValues(getSetting('global'), SETTING_DEFAULTS) },
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Electron's types give getFocusedWindow() the base class, which the BrowserWindow it exports only declares again
  ...{ focusedWindow: () => BrowserWindow.getFocusedWindow(), sidebarWindow, toolWindows, openToolWindow, createWindow, front: () => state.frontSessionId, liveSession, getCachedSession, getMeta },
  projects: { byId: (id) => dbModule.getProject(id), ofFolder: (folder) => projects.projectForCwd(folder) },
});

// What a phone reaches of the files, and the methods that are a phone's own (app/phone-files.ts,
// app/phone-methods.ts). The launcher and the dictations are made after them.
const memoriesHandler = getHandler as RegistryModule['getHandler'];
const phoneAccess = createPhoneFileAccess({ dbModule, claudePlanDirs, shell, uploadsDir: path.join(dbModule.DATA_DIR, 'uploads'), getHandler: memoriesHandler, readOpenedFilesState, projects });
const { localMethods: remoteLocalMethods, onClientClosed: remoteClientClosed } = createPhoneMethods({
  ...{ ipcMain, attachmentsDir: path.join(dbModule.DATA_DIR, 'attachments'), files: phoneAccess, taskManager, activeSessions, terminals: { liveSession, resizeForRemote, releaseRemoteFit }, terminalFanout, sessionNotices },
  ...{ sessionAlerts, launcher: () => sessionLauncher, projects, getHandler, describeOpenedFilesState, notificationMethods: phoneNotificationMethods, dictations: () => phoneDictations },
});

// --- The launcher, what the agents did and Axiboard's tools for sessions (app/session-boot.ts) ---
const sessionHost = {
  ...{ ipcMain, state },
  make: { createSessionControl, createControlTokens, createMcpHttpServer, createRpcHandler, createOpencodeTools, createSquadStore, createSquadDelivery },
  ...{ createSessionLauncher, sessionConfig, getHandler, effectiveSettings, activeSessions, stopsWithTheApp, getCachedSession },
  ...{ notifyRendererProjectsChanged, dbModule, projects, sessionIndexer, transcripts, guarded, guardedEvent, emit, addSink, windowOfPage, log, appUpdates, claudeAccounts, sessionStates, getSetting, setSetting, getHarness },
  ...{ buildProjectsFromCache, disabledHarnessIds, taskManager, places, sessionNotices, sessionAlerts, isLooking, sessionWindows, userNotifications, agentSends, createProjectWorktree, claudeConfigFiles },
};
const launcher = bootLauncher(sessionHost);
const { sessionLauncher, activity, maintenance } = launcher;
const tools = bootSessionTools(sessionHost, launcher);
const { sessionTools, sessionControl, squadDelivery, opencodeTools, giveTools, endTools, endSessionTools, stoppedSessions, sessionMcpDir, CLIS_WITH_TOOLS } = tools;
const { stopSessions } = createStopSessions(sessionHost, tools);

const remoteAuth = createRemoteAuth({ nacl, getSetting, setSetting });
// --- The voice, dictation for the phones, what sessions see of the screen and Axiboard's mouse and keyboard (app/voice-boot.ts) ---
const { voice, phoneDictations, screenControl } = createVoiceAndScreen({
  ...{ ipcMain, addSink, mainWindow: () => state.mainWindow, isPlace, bringForward, windows: { createPageWindow, toolWindowSettings }, contextOf: cliRunContext, newOpencodeId, hideSession, isCliEnabled: harnessEnabled, getSetting },
  ...{ setSetting, sessionTools, launcher: sessionLauncher, log, db: dbModule, saveSettings: (patch) => settingsPatcher.patch('global', patch), sessionOf: (id) => activeSessions.get(id), inChat: insertInChat },
  ...{ inTerminal: (request) => promptImproverWindows.apply(request), notifications: userNotifications, currentId: sessionControl.shared.live.currentId },
});

// --- Remote access, the apps outside Axiboard and the check of the installation (app/remote-boot.ts) ---
const { remoteServer, remoteTunnels, remoteAccessSettings, startRemoteAccess } = createRemoteBoot({
  ...{ ipcMain, createRemoteTunnels, nacl, qrcode, remoteAuth, database: dbModule.database, sessionTools, getSetting, setSetting, emit, addSink, log, getHandler, localMethods: remoteLocalMethods },
  ...{ isScreenOpenTo: (id) => screenControl.isOpenTo(activeSessions.get(id)?.realSessionId || id), onClientClosed: remoteClientClosed, desktopName, launcher: sessionLauncher },
  isWorking: () => [...activeSessions.values()].some((s) => !s.exited && s._cliBusy),
  installation: { wrappers: { guardedEvent }, isCliEnabled: harnessEnabled, effectiveShellProfileId, cleanPtyEnv, dataDir: dbModule.DATA_DIR, terminalEngine: () => state.terminalEngineStatus, configuredCbm, speech: voice.speech },
});

// --- Who is working: a terminal, or a subagent (app/activity-sweeps.ts) ---
const { sendTerminalBusy, startTerminalActivitySweep } = createActivitySweeps({ activeSessions, log, emit, getCachedSession, transcriptPath, DEFAULT_HARNESS });

// --- A session's PTY, the IDE bridge and the terminal engine (app/session-pty-boot.ts) ---
const { wireSessionPty, startIdeBridge, isKeptRunning, claimKnownClaudeId, spawnSessionPty, startTerminalEngine } = bootSessionPty({
  ...{ state, sendTerminalBusy, isOwnStatusReport, applyStatusReport, emit, getCachedSession, notifyRendererProjectsChanged, markBusy, markIdle, progressBusyState, MAX_BUFFER_SIZE, terminalFanout, log, endSessionTools },
  ...{ closeMcpServer, detachMcpServer, activeSessions, knowledge, getSetting, dbModule, initIdeBridge, pty, sessionBegan, cleanPtyEnv, locateHc, createHcEngine, hcSessionName, PROJECTS_DIR, DEFAULT_HARNESS, getHarness, getMeta },
  ...{ startTerminalActivitySweep, opencodeTools, adoptMcpServer, accountWatch, claimSessionId },
});

// --- A session's launch (app/launch-boot.ts) ---
const launch = bootLaunch({
  ...{ ipcMain, state, getMeta, projects, log, activeSessions, sessionWindows, getCachedSession, sessionMcpDir, effectiveSettings, activity, DEFAULT_HARNESS, getHarness, confirmFolderTrust, renewFolderTrust, effectiveShellProfileId, PROJECTS_DIR },
  ...{ endTools, closeMcpServer, opencodeTools, cleanPtyEnv, shellEnvWrapperDir, spawnSessionPty, knowledge, CLIS_WITH_TOOLS, startMcpServer, giveTools, claimKnownClaudeId, startTerminalActivitySweep, wireSessionPty },
  ...{ claudeAccounts, accountWatch },
});

// "Squad messages" in a session's menu: its squad's story.md, written now (ipc/squads.ts).
registerSquadsIpc(ipcMain, () => ({ sessionControl }));

// An interface an agent showed with show_ui, by its id (ipc/genui.ts, genui-store.ts).
registerGenuiIpc(ipcMain, { get: getGenUi, prune: pruneGenUi });

// "New squad…" in a project's menu (src/renderer/views/schedules/squad-dialog.tsx): a ready-made squad's sessions (squad-launch.js, app/squad-start.ts).
registerSquadStart(ipcMain, () => ({ startSquad, sessionLauncher, projects, effectiveSettings, dbModule, log }));

// --- IPC: terminal-resize (fire-and-forget) and close-terminal (app/terminal-size.ts) ---
registerTerminalSize(ipcMain, () => ({ activeSessions, sessionWindows, terminalFanout, setTimeout }));

// --- What the app watches on the disk for its sessions (app/watch-boot.ts) ---
const watching = bootWatching({
  ...{ PROJECTS_DIR, DEFAULT_HARNESS, activeSessions, log, emit, dbModule, copySessionAssignment, rekeySessionLaunch, moveSessionAssignment, rekeyPlanLinks, getHarness, harnessEnabled, claudeHarness, claudeAccounts, refreshFolder },
  ...{ refreshHarnessTitles, notifyRendererProjectsChanged, availableHarnesses, allHarnesses, getHarnessForFolder, sessionCache, opencodeTools },
});

// --- The app's life: what runs in the background, the start and the quit (app/lifecycle-boot.ts) ---
const { scheduleClock } = bootLifecycle({
  ...{ ipcMain, state, startTerminalEngine, launchHelpers: launch.launchHelpers, log, projects, scanSchedules, knowledge, activeSessions, addSink, dbModule, activity, emit, cleanPtyEnv, notifyRendererProjectsChanged },
  ...{ userNotifications, sessionTools, claudeAccounts, guarded, guardedEvent, harnessEnabled, sessionLauncher, shellTools: { resolveShell, isWslShell, claudeAccountPrefix, effectiveShellProfileId }, isTokenVar, getSetting },
  ...{ setSetting, cbmClient, createMergeQueue, createFactory, SettingsModel, windowTheme, voice, webPage: lifecyclePages, windowOfPage, buildMenu, initializeHiddenProjectTimestamps, startIdeBridge, createWindow, openLaunchFiles },
  ...{ startProjectsWatcher: watching.startProjectsWatcher, startHarnessWatchers: watching.startHarnessWatchers, remoteAccessSettings, startRemoteAccess, searchFtsRecreated, populateCacheViaWorker, appUpdates, maintenance },
  ...{ unsavedClose, freezeOpenWindows, remoteTunnels, remoteServer, installerRunner, lspManager, isKeptRunning, taskManager, stopProjectsWatcher: watching.stopProjectsWatcher, stopSessions, vcs, closeDb, installerStore },
  openSecondLaunch,
});
