// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process: its startup, in order (app/entry.ts has done the flags, the data folder and the
// lock; then the IPC registry, then everything else), and the state it shares with the IPC domains
// (ipc/*) and the app's parts (app/*), which read it through getters. Modules are required, so that
// they load in this order and when they are needed; only types, Node's own modules and helpers
// that do nothing at load are imported.
import os from 'os';
import path from 'path';
import { watchContextUsage } from './context-usage';
import { createActivitySweeps } from './app/activity-sweeps';
import { createAlertsBoot } from './app/alerts-boot';
import { createClaudeAccountsWiring } from './app/claude-accounts-wiring';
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
import { createSettingsWiring } from './app/settings-wiring';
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
import type { AlertValues, CatalogScanner, CbmClientModule, CbmLocatorModule, LauncherModule, NoticesModule, RegistryModule, ScheduleReaders, StatesModule, VersionsFor, WebPagesSetup, DbModule, ElectronMain, HarnessesModule, KnowledgeModule, MainSession, ScheduleRunnerModule, SessionIndexerModule, TunnelsModule } from './main-types';

const { app, BrowserWindow, dialog, ipcMain, protocol, shell, webContents } = require('electron') as ElectronMain;
// Capture every IPC handler as it is registered, so the remote-access server
// can call the same functions. Must run before the first registration below.
const { install: installIpcRegistry, getHandler }: RegistryModule = require('./ipc-registry');
installIpcRegistry(ipcMain);
const { addSink, emit } = require('./broadcast') as typeof import('./broadcast');
const nacl = require('tweetnacl') as typeof import('tweetnacl');
const qrcode = require('qrcode-generator') as typeof import('qrcode-generator');
const { createRemoteAuth } = require('./remote-auth') as typeof import('./remote-auth');
const webPage: WebPagesSetup & typeof import('./web-page') = require('./web-page');
const { sessionStates }: StatesModule = require('./session-states');
const transcripts = (require('./transcript-reads') as typeof import('./transcript-reads')).createTranscriptReads();
watchContextUsage(addSink, () => ({ activeSessions, getCachedSession, getSetting, transcripts, emit, log }));
const { sideQuestionReader } = require('./side-questions') as typeof import('./side-questions');
const { markBusy, markIdle, applyStatusReport, isOwnStatusReport } = require('./cli-state') as typeof import('./cli-state');
const { createTerminalFanout } = require('./terminal-fanout') as typeof import('./terminal-fanout');
const { createSessionLauncher }: LauncherModule = require('./remote-launch');
const { createSessionControl, STOP_NOT_CONFIRMED } = require('./session-control') as typeof import('./session-control');
const { createControlTokens } = require('./session-control-tokens') as typeof import('./session-control-tokens');
const { createMcpHttpServer, createRpcHandler } = require('./session-control-mcp') as typeof import('./session-control-mcp');
const { createOpencodeTools } = require('./opencode-tools') as typeof import('./opencode-tools');
const { createSquadStore } = require('./squad-store') as typeof import('./squad-store');
const { createSquadDelivery } = require('./squad-delivery') as typeof import('./squad-delivery');
const { startSquad } = require('./squad-launch') as typeof import('./squad-launch');
const { isTokenVar } = require('./session-mcp-config') as typeof import('./session-mcp-config');
const { createSessionNotices }: NoticesModule = require('./session-notices');
const { createAlertCentre } = require('./app/session-alert-wiring') as import('./app/session-alert-wiring-types').AlertWiringModule;
const { createNotifications } = require('./app/notifications-wiring') as typeof import('./app/notifications-wiring');
const { createFactory } = require('./app/factory-wiring') as typeof import('./app/factory-wiring');
const { createSessionWindows, registerSessionOwners } = require('./session-windows') as typeof import('./session-windows');
const pty = require('node-pty') as typeof import('node-pty');
const log = require('electron-log') as typeof import('electron-log');
const { closeMcpServer, detachMcpServer, adoptMcpServer, startMcpServer, initIdeBridge } = require('./mcp-bridge') as typeof import('./mcp-bridge');
const { createClaudeAccounts } = require('./claude-accounts') as typeof import('./claude-accounts');

// Windows shows an app's notifications under this id (package.json, build.appId).
if (process.platform === 'win32') app.setAppUserModelId?.('com.axiumine.axiboard');

log.transports.file.level = app.isPackaged ? 'info' : 'debug';
log.transports.console.level = app.isPackaged ? 'info' : 'debug';

try { require('electron-reloader')(module, { watchRenderer: true }); } catch {}

// Clean env for child processes — strips Electron internals that cause nested
// Electron apps (or node-pty inside them) to malfunction, and pins a UTF-8
// LC_CTYPE when the launch environment has no locale. See pty-env.js.
const { buildPtyEnv } = require('./pty-env') as typeof import('./pty-env');
const cleanPtyEnv = buildPtyEnv(process.env);

const { createHcEngine, locateHc, hcSessionName } = require('./hc-engine') as typeof import('./hc-engine');
// What changes while the app runs (app/main-state.ts).
const state = createMainState();

// Shell profiles → shell-profiles.js
const { shellProfileChoices, shellProfileIdChoices, resolveShell, isWslShell, claudeAccountPrefix } = require('./shell-profiles') as typeof import('./shell-profiles');
const { scanSchedules } = require('./schedule-runner') as ScheduleRunnerModule;
const { resolveEffectiveSettings } = require('./resolve-effective-settings') as typeof import('./resolve-effective-settings');
const openedFiles = require('./opened-files') as typeof import('./opened-files');
const { scanClaudeLocal }: { scanClaudeLocal: CatalogScanner<typeof import('./claude-local-commands').scanClaudeLocal> } = require('./claude-local-commands');
const { scanCodexLocal }: { scanCodexLocal: CatalogScanner<typeof import('./codex-local-commands').scanCodexLocal> } = require('./codex-local-commands');
const { scanOpencodeLocal }: { scanOpencodeLocal: CatalogScanner<typeof import('./opencode-local-commands').scanOpencodeLocal> } = require('./opencode-local-commands');
const versionsFor: VersionsFor = (require('./session-version') as typeof import('./session-version')).versionsFor;
const { PREVIEW_SCHEMES } = require('./preview-assets') as typeof import('./preview-assets');
protocol.registerSchemesAsPrivileged(PREVIEW_SCHEMES);

// Active PTY sessions
const activeSessions = new Map<string, MainSession>();
/** A running session that stops with the app; herdr-core keeps the others. */
const stopsWithTheApp = (session: MainSession): boolean => !session.exited && !session.pty?.detach;

// --- The app's own updates, from one release to the next (app/window-boot.ts) ---
const appUpdates = createAppUpdates({ state, log, emit, activeSessions, stopsWithTheApp, settle: install => unsavedClose.thenInstall(install) });
const dbModule = require('./db') as DbModule;
const {
  getMeta, getAllMeta, toggleStar, setPinnedOrder, setName, setArchived,
  isCachePopulated, getAllCached, getCachedByFolder, getCachedSessionInfo: getCachedSession, upsertCachedSessions,
  updateCachedAiTitle, deleteCachedSession, deleteCachedFolder, getAllFolderMeta, setFolderMeta,
  upsertSearchEntries, updateSearchTitle, deleteSearchSession, deleteSearchFolder, deleteSearchType,
  searchByType, isSearchIndexPopulated, searchFtsRecreated,
  getSetting, setSetting, deleteSetting,
  copySessionAssignment, moveSessionAssignment, rekeyPlanLinks, rekeySessionLaunch,
  closeDb,
} = dbModule;

const { keepOneHarnessOn } = require('./settings-patch') as typeof import('./settings-patch');
const SettingsModel: AlertValues & typeof import('../../shared/src/settings-model') = require('../../shared/src/settings-model');
const { getHarness, DEFAULT_HARNESS, transcriptPath, availableHarnesses, allHarnesses, progressBusyState,
        harnessForFolder: getHarnessForFolder } = require('./harnesses') as HarnessesModule;
const claudeHarness = getHarness(DEFAULT_HARNESS);
const PROJECTS_DIR = claudeHarness.sessionsRoot();
const PLANS_DIR = path.join(os.homedir(), '.claude', 'plans');
/** The plans folder of each Claude account, ~/.claude's first. */
const claudePlanDirs = () => claudeAccounts.each(id => claudeAccounts.plansDir(id)).map(entry => entry.path);
const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const STATS_CACHE_PATH = path.join(CLAUDE_DIR, 'stats-cache.json');
const PROMPT_HISTORY_PATH = path.join(CLAUDE_DIR, 'history.jsonl');
// Every Claude account of the computer, one for each CLAUDE_CONFIG_DIR (claude-accounts.ts).
const claudeAccounts = createClaudeAccounts({ getSetting, setSetting, defaultProjectsDir: PROJECTS_DIR });
// A side question changes no transcript: the open chats are told to read again.
const sideQuestions = sideQuestionReader(() => claudeAccounts.each(id => (id === 'default' ? PROMPT_HISTORY_PATH : claudeAccounts.historyFile(id))).map(entry => entry.path), () => notifyRendererProjectsChanged('sessions'));
const MAX_BUFFER_SIZE = 256 * 1024;
const ownedSession = createOwnedSession(activeSessions);

// --- What every event does to the windows, the main window and the app menu (app/window-boot.ts) ---
const { pageThrottle, windowTheme } = createWindowSinks({
  state, addSink, activeSessions, getSetting, routesAway: (channel, args) => sessionWindows.routesAway(channel, args),
});
const { createWindow, buildMenu } = createMainWindow({
  state, activeSessions,
  late: () => ({
    getSetting, setSetting, windowTheme, pageThrottle, sidebarWindow, scheduleClock, remoteServer, unsavedClose,
    taskManager, sessionWindows, restoreOpenWindows, freezeOpenWindows, emit, log, activeSessions, stoppedSessions,
    toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows, commandsWindows,
  }),
});

// --- The session cache, the projects and the Git Graph's data (app/data-boot.ts) ---
const { deriveProjectPath } = claudeHarness;

// Session cache → session-cache.js
const sessionCache: { buildProjectsFromCache: Parameters<typeof projects.init>[0]['buildProjectsFromCache'] } & typeof import('./session-cache') = require('./session-cache');
const projects: ScheduleReaders & typeof import('./projects') = require('./projects');
const { SessionIndexer } = require('./session-indexer') as SessionIndexerModule;
const { sessionIndexer } = bootData({
  SessionIndexer, sessionCache, projects, dbModule, claudeAccounts, activeSessions, log, emit, PROJECTS_DIR, PLANS_DIR, claudePlanDirs, allHarnesses,
  onActivity: progress => activity.onRead(progress),
  cacheDb: {
    deleteCachedFolder, getCachedByFolder, getCachedSession: dbModule.getCachedSession, upsertCachedSessions, deleteCachedSession,
    deleteSearchFolder, deleteSearchSession, upsertSearchEntries,
    setFolderMeta, getAllFolderMeta, getAllMeta, getAllCached, getSetting, setSetting, getMeta, setName,
    updateCachedAiTitle, updateSearchTitle,
  },
});
const {
  refreshFolder, reconcileCacheFromFilesystem, buildProjectsFromCache, notifyRendererProjectsChanged, populateCacheViaWorker,
  refreshHarnessTitles, initializeHiddenProjectTimestamps,
} = sessionCache;
// What of the Task Manager a paired phone may use.
const { isOwner: isProcessOwner } = require('./remote-process-usage') as typeof import('./remote-process-usage');

// --- IPC: projects and tracks (app/projects-ipc-wiring.ts), and Claude Code's trust in their folders (app/folder-trust.ts) ---
const { projectFolderPaths, trustFolders, trustingNewFolders, confirmFolderTrust, renewFolderTrust, claudeConfigFiles } = createFolderTrust({
  claudeAccounts, listProjectFolders: id => dbModule.listProjectFolders(id), log, dialog,
});
const { guarded, guardedEvent } = createGuarded(log);
createProjectsIpc(ipcMain, {
  activeSessions, buildProjectsFromCache, dbModule, deleteCachedFolder, deleteSearchFolder, deleteSetting, dialog, getSetting, guarded,
  isCachePopulated, isSearchIndexPopulated, log, notifyRendererProjectsChanged, populateCacheViaWorker, projectFolderPaths, projects,
  PROJECTS_DIR, reconcileCacheFromFilesystem, refreshFolder, sessionIndexer, setSetting, trustFolders, trustingNewFolders,
}, () => ({ mainWindow: state.mainWindow, opencodeTools, hasPendingLaunches: watching.hasPendingLaunches, sweepPendingLaunches: watching.sweepPendingLaunches }));

// --- IPC: schedules, Git, Pull Requests, project files and worktrees (app/repo-wiring.ts) ---
const { vcs, createProjectWorktree } = createRepoIpc({
  ipcMain, dialog, wrappers: { guarded, guardedEvent }, dbModule, projects, log, emit, getSetting, trustingNewFolders,
  late: () => ({ mainWindow: state.mainWindow, scheduling: activity.scheduling, testCheck: scheduleClock.testCheck }),
});

// --- IPC: Node Knowledge tab (app/knowledge-wiring.ts, codebase-memory-mcp) ---
// cbm-locator.ts, cbm-client.ts and knowledge.ts stay CommonJS: they are required here.
const knowledge = require('./knowledge') as KnowledgeModule;
const { cbmClient, configuredCbm } = createKnowledge({
  ipcMain, dialog, dbModule, log, emit, addSink, knowledge, projects, watchRepo: vcs.watchRepo,
  cbmLocator: require('./cbm-locator') as CbmLocatorModule, createCbmClient: (require('./cbm-client') as CbmClientModule).createCbmClient,
  graphOff: (folders, kept) => opencodeTools.graphOff(folders, kept), mainWindow: () => state.mainWindow,
});

// --- The editor's language servers, Format Document and Go to Definition (app/lsp-wiring.ts) ---
const { lspManager } = createLspWiring({
  ipcMain, db: dbModule, log, getSetting, projects, wrappers: { guarded, guardedEvent },
  late: () => ({ settingsPatcher, knowledge, mainWindow: state.mainWindow, dialog }),
});
// The hook of the saved /btw answers, a feature that is gone: taken out of Claude's settings (claude-hook-settings.ts).
removeSideAnswersHooks({
  installed: app.isPackaged && !isTestPackage(process.execPath),
  files: () => claudeAccounts.each(id => claudeAccounts.settingsFile(id)).map(entry => entry.path),
});

// --- Files and the app's own handlers (app/files-boot.ts) ---
const { readOpenedFilesState, describeOpenedFilesState, saveOpenedFilesState, drafts } = createFilesBoot({
  ipcMain, dataDir: dbModule.DATA_DIR, emit, log, dialog, mainWindow: () => state.mainWindow,
  opened: { getSetting, setSetting, emit, deleteSearchType, upsertSearchEntries },
  state: { appUpdates, CLAUDE_DIR, claudeAccounts, cleanPtyEnv, dbModule, DEFAULT_HARNESS, deriveProjectPath, dialog, getSetting, harnessEnabled, log, PLANS_DIR, projects, PROJECTS_DIR, STATS_CACHE_PATH },
  registerSidebarCounts: (require('./ipc/sidebar-counts') as import('./ipc/sidebar-counts-types').SidebarCountsModule).register,
});

// --- IPC: sessions (ipc/sessions.ts) ---
// The search, the previews and the lists of sessions, a session stopped,
// starred, pinned, renamed, read, launched or archived, its state and notices,
// and the session in front. main.ts's state is read through these getters when
// a window or a phone asks.
require('./ipc/sessions').register(ipcMain, {
  get activeSessions() { return activeSessions; }, get dbModule() { return dbModule; },
  get frontSessionId() { return state.frontSessionId; }, set frontSessionId(value) { state.frontSessionId = value; },
  get getCachedSession() { return getCachedSession; }, get log() { return log; }, get mainWindow() { return state.mainWindow; },
  get messageWindows() { return messageWindows; }, get messageSearch() { return messageSearch; }, get processMonitor() { return processMonitor; }, get notifyRendererProjectsChanged() { return notifyRendererProjectsChanged; },
  get opencodeTools() { return opencodeTools; }, get searchByType() { return searchByType; },
  get sessionAlerts() { return sessionAlerts; }, get sessionLauncher() { return sessionLauncher; },
  get sessionNotices() { return sessionNotices; }, get sessionsReady() { return state.sessionsReady; },
  get sessionStates() { return sessionStates; }, get setArchived() { return setArchived; }, get setName() { return setName; },
  get sideQuestions() { return sideQuestions; },
  get setPinnedOrder() { return setPinnedOrder; }, get STOP_NOT_CONFIRMED() { return STOP_NOT_CONFIRMED; },
  get toggleStar() { return toggleStar; }, get transcripts() { return transcripts; }, get updateSearchTitle() { return updateSearchTitle; },
});

// The overview's search in messages: the ids of the sessions whose first or
// last `n` messages hold the query (message-windows.js, which reads only the
// sessions the full-text index finds), or any of them (`all`).
const messageWindows = require('./message-windows') as typeof import('./message-windows');
const messageSearch = createMessageSearch(() => dbModule.database.name);

// The values a setting has until it is saved (app/setting-defaults.ts).
const { SETTING_DEFAULTS } = require('./app/setting-defaults') as typeof import('./app/setting-defaults');

// --- Harness enablement ---
//
// A disabled harness is not scanned, not watched, not listed as something to
// start, and its sessions are hidden. Its cached rows are deliberately KEPT:
// re-enabling then costs an incremental reconcile rather than a full re-index,
// and nothing is lost if the toggle was a mistake.
function disabledHarnessIds() {
  const global = getSetting('global') || {};
  return new Set(global.disabledHarnesses || []);
}

function harnessEnabled(id: string | null | undefined) {
  return !disabledHarnessIds().has(id || DEFAULT_HARNESS);
}

// --- IPC: settings, and what follows a CLI switched on or off (app/settings-wiring.ts) ---
const { settingsPatcher } = createSettingsWiring({
  ipcMain,
  state: {
    allHarnesses, deleteSetting, disabledHarnessIds, effectiveSettings, getHarness, getSetting, shellProfileChoices, keepOneHarnessOn,
    log, projects, setSetting, SETTING_DEFAULTS, SettingsModel,
  },
  late: () => ({ opencodeTools, terminalEngineStatus: state.terminalEngineStatus }),
  launchableHarnessIds: () => allHarnesses().filter(h => h.buildLaunchArgs).map(h => h.id),
  harness: {
    stopHarnessWatchers: () => watching.stopHarnessWatchers(), startHarnessWatchers: () => watching.startHarnessWatchers(),
    restartProjectsWatcher: () => watching.restartProjectsWatcher(),
    reconcileCacheFromFilesystem, notifyRendererProjectsChanged, emit, log,
  },
  patcher: {
    getSetting, setSetting, dbModule, webContents, emit, log, lspManager,
    opencodeTools: { settingsChanged: () => opencodeTools.settingsChanged() },
    guardRulesChanged: () => launch.guardRulesChanged(),
    shellProfileIds: () => shellProfileIdChoices(getSetting('global')),
  },
});
// A terminal's startup files, and the shell profile a session starts with (app/launch-boot.ts).
const { shellEnvWrapperDir, effectiveShellProfileId } = createShellSessions({ dataDir: dbModule.DATA_DIR, getSetting, defaultProfile: () => SETTING_DEFAULTS.shellProfile });

// --- The command catalog, the prompt improver and the installers (app/cli-tools-wiring.ts) ---
const newOpencodeId = () => getHarness('opencode').newSessionId();
const hideSession = (id: string) => setArchived(id, 1); // of a question that the app itself asks a CLI
// cli-run-context.ts and installers/ stay CommonJS: they are required here.
const { InstallerStore } = require('./installers/store') as import('./installers/types').InstallerStoreModule;
const { InstallerRunner } = require('./installers/runner') as import('./installers/types').InstallerRunnerModule;
const { cliRunContext, installerStore, installerRunner } = createCliTools({
  ipcMain, dialog, getSetting, setSetting, emit, log, harnessEnabled, DEFAULT_HARNESS, versionsFor, scanClaudeLocal, scanCodexLocal, scanOpencodeLocal,
  transcriptPath, activeSessions, getCachedSession, claudeAccounts, newOpencodeId, hideSession, database: dbModule.database,
  InstallerStore, InstallerRunner, installers: require('./installers/ipc') as import('./installers/types').InstallersIpcModule,
  notify: (sessionId, sent) => userNotifications.send(sessionId, sent), mainWindow: () => state.mainWindow,
  createCliRunContext: get => (require('./app/cli-run-context') as import('./app/cli-run-context-types').CliRunContextModule).createCliRunContext(get),
  run: {
    claudeAccountPrefix, cleanPtyEnv, effectiveShellProfileId, getMeta, isTokenVar, isWslShell, ownedSession, projects, resolveShell, transcripts,
  },
});

function effectiveSettings(projectPath: string | null | undefined) {
  const global = getSetting('global') || {};
  const project = (projectPath ? getSetting(`project:${projectPath}`) || {} : {});
  return resolveEffectiveSettings(SETTING_DEFAULTS, global, project);
}

// Task processes deliberately live outside activeSessions. A server can be
// stopped, restarted, or reattached without changing an AI session lifecycle.
const { taskManager, processMonitor } = createProcessUsage({
  ipcMain, dbModule, log, emit, getSetting, cleanPtyEnv, resolveShell, effectiveSettings, projects, activeSessions, ownedSession,
  cbmClient, knowledge, isProcessOwner, mainWindow: () => state.mainWindow,
  registerGraphUsage: (require('./graph-usage') as import('./graph-usage-types').GraphUsageModule).registerGraphUsage,
});

// --- IPC: terminals (ipc/terminals.ts) ---
// The running plain terminals, for the renderer to restore, the terminal
// engine, and what is typed into a session's terminal. main.ts's state is read
// through these getters when a window asks.
require('./ipc/terminals').register(ipcMain, {
  get activeSessions() { return activeSessions; }, get sessionsReady() { return state.sessionsReady; },
  get squadDelivery() { return squadDelivery; }, get terminalEngineStatus() { return state.terminalEngineStatus; },
});

// --- The Claude accounts (app/claude-accounts-wiring.ts) ---
const { accountWatch } = createClaudeAccountsWiring({
  ipcMain, claudeAccounts, PROJECTS_DIR, DEFAULT_HARNESS, activeSessions, liveSession: ownedSession, claudeConfigDir: processMonitor.claudeConfigDir,
  getCachedSession, dbModule, notifyRendererProjectsChanged, restartProjectsWatcher: () => watching.restartProjectsWatcher(), reconcileCacheFromFilesystem, emit, log,
  frontSessionId: () => state.frontSessionId, mainWindow: () => state.mainWindow, dialog,
});

// --- The windows of their own (app/own-windows.ts) ---
const ownWindows = createOwnWindows({
  ipcMain, addSink, getSetting, setSetting, windowTheme, pageThrottle, openedFiles, watchRepo: vcs.watchRepo,
  mainWindow: () => state.mainWindow, isQuitting: () => state.appIsQuitting, rememberOpenWindows: () => rememberOpenWindows,
});
const {
  toolWindows, toolWindowSettings, openToolWindow, bringForward, createPageWindow, sidebarWindow, projectWindows, compareWindows, fileWindows, changesWindows,
} = ownWindows;
const { viewerFileWindows } = ownWindows.viewerWindows;

// --- Shortcuts, untitled files, files opened from the system and the other small windows (app/page-tools-wiring.ts) ---
// The ones that stay CommonJS are required here.
const { createShortcuts } = require('./shortcuts-store') as import('./shortcuts-store-types').ShortcutsModule;
const { UntitledWindows } = require('./app/untitled-window') as import('./app/untitled-types').UntitledWindowsModule;
const { UnsavedClose } = require('./app/unsaved-close') as import('./app/untitled-types').UnsavedCloseModule;
const {
  places, isPlace, unsavedClose, openLaunchFiles, openSecondLaunch, windowOfPage, webWindows, commandsWindows, insertInChat, promptImproverWindows,
} = createPageTools({
  ipcMain, dialog, addSink, getSetting, setSetting, drafts, webPage, windows: ownWindows, openedFiles, readOpenedFilesState, saveOpenedFilesState, emit, log,
  createShortcuts, UntitledWindows, UnsavedClose, createCommandsWindow: (...args) => require('./app/commands-window').createCommandsWindow(...args),
  mainWindow: () => state.mainWindow, projectsRoot: () => projects.projectsRoot(),
  stay: () => {
    state.appIsQuitting = false;
    appUpdates.installStopped();
  },
  toolWindowKindOf: page => windowPin.toolWindowKindOf(page), sessionWindows: () => sessionWindows,
});

// --- Which windows open again, their pin and their handlers (app/window-keeping.ts) ---
const { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows, windowPin } = createWindowKeeping({
  ipcMain, getSetting, setSetting, dbModule, log, mainWindow: () => state.mainWindow, sessionWindows: () => sessionWindows,
  windows: ownWindows, webWindows, commandsWindows,
});

// --- Remote terminals and launches ---
const terminalFanout = createTerminalFanout();
// A live session by its id, and its PTY's size as a phone fits it and gives it
// back (app/terminal-io.ts). main.ts's state is read when they run.
const { liveSession, resizeForRemote, releaseRemoteFit } = require('./app/terminal-io').createRemoteTerminals(() => ({ activeSessions, terminalFanout }));

// --- Who hears of a session: its notices, its own window and its alerts (app/alerts-boot.ts) ---
const desktopName = os.hostname().replace(/\.local$/, '');
const {
  sessionNotices, sessionWindows, phoneNotificationMethods, agentSends, sessionAlerts, userNotifications, isLooking,
} = createAlertsBoot({
  ipcMain, createSessionNotices, createSessionWindows, registerSessionOwners, createNotifications, createAlertCentre, emit, addSink, log,
  createPageWindow, bringForward, activeSessions, mainWindow: () => state.mainWindow, isQuitting: () => state.appIsQuitting,
  rememberOpenWindows: () => rememberOpenWindows(), database: dbModule.database, sentDir: path.join(dbModule.DATA_DIR, 'sent'),
  desktopName, remote: () => ({ auth: remoteAuth, server: remoteServer }), transcripts, getHarness, store: dbModule,
  settings: () => SettingsModel.effectiveGlobalValues(getSetting('global'), SETTING_DEFAULTS),
  focusedWindow: () => BrowserWindow.getFocusedWindow(), sidebarWindow, toolWindows, openToolWindow, createWindow, front: () => state.frontSessionId,
  liveSession, getCachedSession, getMeta,
  projects: { byId: id => dbModule.getProject(id), ofFolder: folder => projects.projectForCwd(folder) },
});

// What a phone reaches of the files, and the methods that are a phone's own (app/phone-files.ts,
// app/phone-methods.ts). The launcher and the dictations are made after them.
const phoneAccess = createPhoneFileAccess({
  dbModule, claudePlanDirs, shell, uploadsDir: path.join(dbModule.DATA_DIR, 'uploads'), getHandler, readOpenedFilesState, projects,
});
const { localMethods: remoteLocalMethods, onClientClosed: remoteClientClosed } = createPhoneMethods({
  ipcMain, attachmentsDir: path.join(dbModule.DATA_DIR, 'attachments'), files: phoneAccess, taskManager, activeSessions,
  terminals: { liveSession, resizeForRemote, releaseRemoteFit }, terminalFanout, sessionNotices, sessionAlerts,
  launcher: () => sessionLauncher, projects, getHandler, describeOpenedFilesState, notificationMethods: phoneNotificationMethods,
  dictations: () => phoneDictations,
});

// --- The launcher, what the agents did and Axiboard's tools for sessions (app/session-boot.ts) ---
const sessionHost = {
  ipcMain, state, make: { createSessionControl, createControlTokens, createMcpHttpServer, createRpcHandler, createOpencodeTools, createSquadStore, createSquadDelivery },
  createSessionLauncher, sessionConfig: require('../../shared/src/session-config') as typeof import('../../shared/src/session-config'), getHandler, effectiveSettings, activeSessions, stopsWithTheApp,
  getCachedSession, notifyRendererProjectsChanged, dbModule, projects, sessionIndexer, transcripts, guarded, guardedEvent, emit, addSink,
  windowOfPage, log, appUpdates, claudeAccounts, sessionStates, getSetting, setSetting, getHarness, buildProjectsFromCache,
  disabledHarnessIds, taskManager, places, sessionNotices, sessionAlerts, isLooking, sessionWindows, userNotifications, agentSends,
  createProjectWorktree, claudeConfigFiles,
};
const launcher = bootLauncher(sessionHost);
const { sessionLauncher, activity, maintenance } = launcher;
const tools = bootSessionTools(sessionHost, launcher);
const { sessionTools, sessionControl, squadDelivery, opencodeTools, giveTools, endTools, endSessionTools, stoppedSessions, sessionMcpDir, CLIS_WITH_TOOLS } = tools;
const { stopSessions } = createStopSessions(sessionHost, tools);

const remoteAuth = createRemoteAuth({ nacl, getSetting, setSetting });
// --- The voice, dictation for the phones, what sessions see of the screen and Axiboard's mouse and keyboard (app/voice-boot.ts) ---
const { voice, phoneDictations, screenControl } = createVoiceAndScreen({
  ipcMain, addSink, mainWindow: () => state.mainWindow, isPlace, bringForward, windows: { createPageWindow, toolWindowSettings },
  contextOf: cliRunContext, newOpencodeId, hideSession, isCliEnabled: harnessEnabled, getSetting, setSetting, sessionTools,
  launcher: sessionLauncher, log, db: dbModule, saveSettings: patch => settingsPatcher.patch('global', patch), sessionOf: id => activeSessions.get(id),
  inChat: insertInChat, inTerminal: request => promptImproverWindows.apply(request), notifications: userNotifications,
  currentId: sessionControl.shared.live.currentId,
});

// --- Remote access, the apps outside Axiboard and the check of the installation (app/remote-boot.ts) ---
const { createRemoteTunnels } = require('./remote-tunnels') as TunnelsModule;
const { remoteServer, remoteTunnels, remoteAccessSettings, startRemoteAccess } = createRemoteBoot({
  ipcMain, createRemoteTunnels, nacl, qrcode, remoteAuth, database: dbModule.database, sessionTools, getSetting, setSetting, emit, addSink, log, getHandler,
  localMethods: remoteLocalMethods, isScreenOpenTo: id => screenControl.isOpenTo(activeSessions.get(id)?.realSessionId || id),
  onClientClosed: remoteClientClosed, desktopName, isWorking: () => [...activeSessions.values()].some(s => !s.exited && s._cliBusy),
  installation: {
    wrappers: { guardedEvent }, isCliEnabled: harnessEnabled, effectiveShellProfileId, cleanPtyEnv, dataDir: dbModule.DATA_DIR,
    terminalEngine: () => state.terminalEngineStatus, configuredCbm, speech: voice.speech,
  },
});

// --- Who is working: a terminal, or a subagent (app/activity-sweeps.ts) ---
const { sendTerminalBusy, startTerminalActivitySweep } = createActivitySweeps({ activeSessions, log, emit, getCachedSession, transcriptPath, DEFAULT_HARNESS });

// --- A session's PTY, the IDE bridge and the terminal engine (app/session-pty-boot.ts) ---
const { wireSessionPty, startIdeBridge, isKeptRunning, claimKnownClaudeId, spawnSessionPty, startTerminalEngine } = bootSessionPty({
  state, sendTerminalBusy, isOwnStatusReport, applyStatusReport, emit, getCachedSession, notifyRendererProjectsChanged, markBusy, markIdle,
  progressBusyState, MAX_BUFFER_SIZE, terminalFanout, log, endSessionTools, closeMcpServer, detachMcpServer, activeSessions, knowledge,
  getSetting, dbModule, initIdeBridge, pty, sessionBegan, cleanPtyEnv, locateHc, createHcEngine, hcSessionName, PROJECTS_DIR, DEFAULT_HARNESS,
  getHarness, getMeta, startTerminalActivitySweep, opencodeTools, adoptMcpServer, accountWatch, claimSessionId,
});

// --- A session's launch (app/launch-boot.ts) ---
const launch = bootLaunch({
  ipcMain, state, getMeta, projects, log, activeSessions, sessionWindows, getCachedSession, sessionMcpDir, effectiveSettings, activity, DEFAULT_HARNESS,
  getHarness, confirmFolderTrust, renewFolderTrust, effectiveShellProfileId, PROJECTS_DIR, endTools, closeMcpServer, opencodeTools, cleanPtyEnv, shellEnvWrapperDir,
  spawnSessionPty, knowledge, CLIS_WITH_TOOLS, startMcpServer, giveTools, claimKnownClaudeId, startTerminalActivitySweep,
  wireSessionPty, claudeAccounts, accountWatch,
});

// "Squad messages" in a session's menu: its squad's story.md, written now (ipc/squads.ts).
require('./ipc/squads').register(ipcMain, () => ({ sessionControl }));

// An interface an agent showed with show_ui, by its id (ipc/genui.ts, genui-store.ts).
const { get: getGenUi, prune: pruneGenUi } = require('./genui-store') as typeof import('./genui-store');
require('./ipc/genui').register(ipcMain, { get: getGenUi, prune: pruneGenUi });

// "New squad…" in a project's menu (src/renderer/views/schedules/squad-dialog.tsx): a ready-made squad's sessions (squad-launch.js, app/squad-start.ts).
require('./app/squad-start').register(ipcMain, () => ({ startSquad, sessionLauncher, projects, effectiveSettings, dbModule, log }));

// --- IPC: terminal-resize (fire-and-forget) and close-terminal (app/terminal-size.ts) ---
require('./app/terminal-size').register(ipcMain, () => ({ activeSessions, sessionWindows, terminalFanout, setTimeout }));

// --- What the app watches on the disk for its sessions (app/watch-boot.ts) ---
const watching = bootWatching({
  PROJECTS_DIR, DEFAULT_HARNESS, activeSessions, log, emit, dbModule, copySessionAssignment, rekeySessionLaunch, moveSessionAssignment,
  rekeyPlanLinks, getHarness, harnessEnabled, claudeHarness, claudeAccounts, refreshFolder, refreshHarnessTitles, notifyRendererProjectsChanged,
  availableHarnesses, allHarnesses, getHarnessForFolder, sessionCache, opencodeTools,
});

// --- The app's life: what runs in the background, the start and the quit (app/lifecycle-boot.ts) ---
const { scheduleClock } = bootLifecycle({
  ipcMain, state, startTerminalEngine, launchHelpers: launch.launchHelpers, log, projects, scanSchedules, knowledge, activeSessions, addSink, dbModule,
  activity, emit, cleanPtyEnv, notifyRendererProjectsChanged, userNotifications, sessionTools, claudeAccounts, guarded, guardedEvent,
  harnessEnabled, sessionLauncher, shellTools: { resolveShell, isWslShell, claudeAccountPrefix, effectiveShellProfileId }, isTokenVar,
  getSetting, setSetting, cbmClient, createMergeQueue, createFactory, SettingsModel, windowTheme, voice, webPage, windowOfPage, buildMenu,
  initializeHiddenProjectTimestamps, startIdeBridge, createWindow, openLaunchFiles, startProjectsWatcher: watching.startProjectsWatcher,
  startHarnessWatchers: watching.startHarnessWatchers, remoteAccessSettings, startRemoteAccess, searchFtsRecreated, populateCacheViaWorker,
  appUpdates, maintenance, unsavedClose, freezeOpenWindows, remoteTunnels, remoteServer, installerRunner, lspManager, isKeptRunning,
  taskManager, stopProjectsWatcher: watching.stopProjectsWatcher, stopSessions, vcs, closeDb, installerStore, openSecondLaunch,
});
