// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process: its startup, in order (cli-flags first, then the IPC
// registry, then the data folder, then everything else), the state the IPC
// domains (ipc/*) and the app's parts (app/*) read through getters, and the
// helpers that stayed here. Modules are required, not imported, so that they
// load in this order and when they are needed.
import os from 'os';
import type { BrowserWindow as BrowserWindowType, MenuItemConstructorOptions, WindowOpenHandlerResponse } from 'electron';
import type { HcEngine } from './hc-engine';
import type { ClientHandle } from './remote-server';
import type { Harness, SessionRow } from './harnesses/types';
import type { MemoriesAnswer } from '../../shared/src/remote/dto-files';
import type { SessionContext } from './command-catalog';
import type { TranscriptHarness } from './transcript-reader';
type OpenedFilesState = ReturnType<typeof import('./opened-files').normalizeOpenedFiles>;
import type { CatalogLocalScanner, CatalogVersion, CbmClientModule, CbmLocatorModule, CommandCatalogOptions, DbModule, ElectronMain, GlobalSettings, HarnessesModule, KnowledgeModule, LauncherDeps, LaunchErrorOptions, McpGraphArg, ControlDeps, MainSession, ProcessOwner, SessionMetaRow, ProjectSettings, ProjectWindowsDeps, ScheduleRunnerModule, SessionTools, SpawnPtyArgs, SessionIndexerModule, SidebarOptions } from './main-types';

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, protocol, safeStorage, screen, session: electronSession, shell, ShareMenu, webContents } = require('electron') as ElectronMain;
// `--help` and `--version` answer and exit here, before anything below runs (cli-flags.js).
require('./cli-flags').answerCliFlags(process.argv, app);
// Capture every IPC handler as it is registered, so the remote-access server
// can call the same functions. Must run before the first registration below.
const { install: installIpcRegistry, getHandler } = require('./ipc-registry') as typeof import('./ipc-registry');
installIpcRegistry(ipcMain);
const { addSink, emit } = require('./broadcast') as typeof import('./broadcast');
const nacl = require('tweetnacl') as typeof import('tweetnacl');
const qrcode = require('qrcode-generator') as typeof import('qrcode-generator');
const { createRemoteProtocol } = require('../../shared/src/remote-protocol') as typeof import('../../shared/src/remote-protocol');
const { createRemoteAuth } = require('./remote-auth') as typeof import('./remote-auth');
const { createRemoteApi } = require('./remote-api') as typeof import('./remote-api');
const { createRemoteServer, reachableAddresses, pairingLink } = require('./remote-server') as typeof import('./remote-server');
const webPage = require('./web-page') as typeof import('./web-page');
const { createRemoteTunnels } = require('./remote-tunnels') as typeof import('./remote-tunnels');
const { sessionStates } = require('./session-states') as typeof import('./session-states');
const { subagentsDirFor, subagentsRunning } = require('./subagent-activity') as typeof import('./subagent-activity');
const { readViewerEntriesSince, conversationTail, conversationBefore } = require('./transcript-reader') as typeof import('./transcript-reader');
const { sideQuestionReader } = require('./side-questions') as typeof import('./side-questions');
const { ANSWERS_FILE_NAME } = require('./side-answers') as typeof import('./side-answers');
const { createPromptImprover } = require('./prompt-improver') as typeof import('./prompt-improver');
const { createPromptImproverWindows } = require('./prompt-improver-windows') as typeof import('./prompt-improver-windows');
const PromptImproverModel = require('../../shared/src/prompt-improver-model') as typeof import('../../shared/src/prompt-improver-model');
const { markBusy, markIdle, applyStatusReport, isOwnStatusReport, takeStatusRecords } = require('./cli-state') as typeof import('./cli-state');
const { createTerminalFanout } = require('./terminal-fanout') as typeof import('./terminal-fanout');
const { createSessionLauncher } = require('./remote-launch') as typeof import('./remote-launch');
const { createSessionControl, lastMessages, STOP_NOT_CONFIRMED } = require('./session-control') as typeof import('./session-control');
const { createControlTokens } = require('./session-control-tokens') as typeof import('./session-control-tokens');
const { createMcpHttpServer, createRpcHandler } = require('./session-control-mcp') as typeof import('./session-control-mcp');
const { createOpencodeTools } = require('./opencode-tools') as typeof import('./opencode-tools');
const { newMessageId } = require('./opencode-sessions') as typeof import('./opencode-sessions');
const { createSquadStore } = require('./squad-store') as typeof import('./squad-store');
const { createSquadDelivery } = require('./squad-delivery') as typeof import('./squad-delivery');
const { startSquad } = require('./squad-launch') as typeof import('./squad-launch');
const { isTokenVar, newLaunchId, sessionMcpOptions, removeSessionMcpFiles, removeLaunchFiles, withoutToken } = require('./session-mcp-config') as typeof import('./session-mcp-config');
const { launchedClaudeSettings, guardHooks, writeGuardRules, followGuardRules } = require('./launched-settings') as typeof import('./launched-settings');
const { createSessionNotices } = require('./session-notices') as typeof import('./session-notices');
const { createSessionAlerts } = require('./session-alerts') as typeof import('./session-alerts');
const { createLookingCheck, createDesktopNotifications } = require('./desktop-notifications') as typeof import('./desktop-notifications');
const { createSessionWindows } = require('./session-windows') as typeof import('./session-windows');
const { createSidebarWindow } = require('./sidebar-window') as typeof import('./sidebar-window');
const { listFoldersForPhone, createFolder, createPhoneFiles } = require('./remote-files') as typeof import('./remote-files');
const { createListedFiles, probeFiles, probeStats } = require('./remote-listed-files') as typeof import('./remote-listed-files');
const { withPlanFiles } = require('./remote-plan') as typeof import('./remote-plan');
const { createRemoteTasks } = require('./remote-tasks') as typeof import('./remote-tasks');
const { createAttachments } = require('./remote-attachments') as typeof import('./remote-attachments');
const { LAST_ADDED_FOLDER_KEY, pickerStartFolder } = require('./folder-picker') as typeof import('./folder-picker');
const { keepWindowOnClose, showWindow, createPowerSaveGuard } = require('./window-lifecycle') as typeof import('./window-lifecycle');
const { createLicenseDocuments, ABOUT } = require('./license-documents') as typeof import('./license-documents');
const { Worker } = require('worker_threads') as typeof import('worker_threads');
const { execFile } = require('child_process') as typeof import('child_process');
const path = require('path') as typeof import('path');
const fs = require('fs') as typeof import('fs');
const pty = require('node-pty') as typeof import('node-pty');
const log = require('electron-log') as typeof import('electron-log');
// getFolderIndexMtimeMs moved to session-cache.js
const {
  startMcpServer, closeMcpServer, detachMcpServer, adoptMcpServer, reconcileMcpServers, initIdeBridge, DEFAULT_IDE_BASE_PORT,
  shutdownAll: shutdownAllMcp, resolvePendingDiff, listPendingDiffs, rekeyMcpServer, cleanStaleLockFiles,
} = require('./mcp-bridge') as typeof import('./mcp-bridge');
const { fetchAndTransformUsage } = require('./claude-auth') as typeof import('./claude-auth');
const { createClaudeAccounts, claudeFolderPath } = require('./claude-accounts') as typeof import('./claude-accounts');
const { runStatsCommand, refreshStatsCache } = require('./stats-refresh') as typeof import('./stats-refresh');
const { readHead } = require('./jsonl-scan') as typeof import('./jsonl-scan');
const codexAuth = require('./codex-auth') as typeof import('./codex-auth');
const appPaths = require('./app-paths') as typeof import('./app-paths');
const { describeOpenWindows, windowsToRestore } = require('./window-restore') as typeof import('./window-restore');

// AXIBOARD_DATA_DIR isolates a dev/test instance from the installed app (app-paths.ts).
appPaths.applyDataDir(app);

// Windows shows an app's notifications under this id (package.json, build.appId).
if (process.platform === 'win32') app.setAppUserModelId?.('com.axiumine.axiboard');

log.transports.file.level = app.isPackaged ? 'info' : 'debug';
log.transports.console.level = app.isPackaged ? 'info' : 'debug';

try { require('electron-reloader')(module, { watchRenderer: true }); } catch {};

// Clean env for child processes — strips Electron internals that cause nested
// Electron apps (or node-pty inside them) to malfunction, and pins a UTF-8
// LC_CTYPE when the launch environment has no locale. See pty-env.js.
const { buildPtyEnv, bypassLoopbackProxy } = require('./pty-env') as typeof import('./pty-env');
const cleanPtyEnv = buildPtyEnv(process.env);

// Sessions can run in herdr-core (hc-engine.js), which keeps them alive when
// Axiboard quits; with no hc, or with it turned off, they run here in node-pty.
const { createHcEngine, locateHc, hcSessionName } = require('./hc-engine') as typeof import('./hc-engine');
let hcEngine: HcEngine | null = null;
let terminalEngineStatus: { engine: string; reason?: string; version?: string; source?: string; path?: string; session?: string } = { engine: 'inside', reason: 'starting' };
// Handlers that list or start sessions wait until the ones hc kept are found again.
let sessionsReady: Promise<unknown> = Promise.resolve();
const { shouldStartFresh, shouldBlockArchivedSession, findOpenSession } = require('./session-launch') as typeof import('./session-launch');
const { createTerminalActivity } = require('./terminal-activity') as typeof import('./terminal-activity');

// Shell profiles → shell-profiles.js
const { discoverShellProfiles, getShellProfiles, resolveShell, isWindows, isWslShell, windowsToWslPath, shellArgs, quoteArgvForShell, envSourcePrefix, claudeAccountPrefix, claudeConversationPrefix, loopbackProxyPrefix } = require('./shell-profiles') as typeof import('./shell-profiles');
const { scanSchedules } = require('./schedule-runner') as ScheduleRunnerModule;
const shellEnv = require('./shell-env') as typeof import('./shell-env');
const { encodeProjectPath } = require('./encode-project-path') as typeof import('./encode-project-path');
const { resolveEffectiveSettings } = require('./resolve-effective-settings') as typeof import('./resolve-effective-settings');
const { stagedVersion } = require('./git') as typeof import('./git');
const { listProjectDirectory, readProjectFile, readPreviewFile, openFileExternally, resolveProjectEntry, isViewableFile, previewType } = require('./project-files') as typeof import('./project-files');
const openedFiles = require('./opened-files') as typeof import('./opened-files');
const { manageProjectEntry, trashProjectEntries, revealFile, shareFile, createProjectEntry, duplicateProjectEntry, pasteProjectEntry } = require('./file-management') as typeof import('./file-management');
const FileSelection = require('../../shared/src/file-selection') as typeof import('../../shared/src/file-selection');
const { createDraftStore } = require('./file-drafts') as typeof import('./file-drafts');
const fileTimeline = require('./file-timeline') as typeof import('./file-timeline');
const projectSearch = require('./project-search') as typeof import('./project-search');
const { readPlans, linkPlans, projectResolver } = require('./plans-source') as typeof import('./plans-source');
const { resolveTerminalFiles, resolveDocumentLink } = require('./terminal-file-links') as typeof import('./terminal-file-links');
const { createCommandCatalog } = require('./command-catalog') as typeof import('./command-catalog');
const { createDocsRefresher } = require('./command-docs-refresh') as typeof import('./command-docs-refresh');
const { scanClaudeLocal } = require('./claude-local-commands') as typeof import('./claude-local-commands');
const { scanCodexLocal } = require('./codex-local-commands') as typeof import('./codex-local-commands');
const { scanOpencodeLocal } = require('./opencode-local-commands') as typeof import('./opencode-local-commands');
const sessionVersion = require('./session-version') as typeof import('./session-version');
const { PREVIEW_SCHEME, PREVIEW_SCHEMES, handlePreviewAssetRequest } = require('./preview-assets') as typeof import('./preview-assets');
protocol.registerSchemesAsPrivileged(PREVIEW_SCHEMES);
const { createTaskManager } = require('./task-manager') as typeof import('./task-manager');
const { createProcessMonitor } = require('./process-monitor') as typeof import('./process-monitor');
const { lastAssistantMessage } = require('./session-preview') as typeof import('./session-preview');


// --- Auto-updater (only in packaged builds that ship an update feed) ---
// A local build made with publish disabled has no app-update.yml, so it skips
// the updater instead of failing every check.
let autoUpdater = null;
if ((app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) || process.env.FORCE_UPDATER) {
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  if (!app.isPackaged) autoUpdater.forceDevUpdateConfig = true;

  function sendUpdaterEvent(type: string, data?: unknown) {
    log.info(`[updater] ${type}`, data || '');
    emit('updater-event', type, data);
  }
  autoUpdater.on('checking-for-update', () => sendUpdaterEvent('checking'));
  autoUpdater.on('update-available', (info: unknown) => sendUpdaterEvent('update-available', info));
  autoUpdater.on('update-not-available', (info: unknown) => sendUpdaterEvent('update-not-available', info));
  autoUpdater.on('download-progress', (progress: unknown) => sendUpdaterEvent('download-progress', progress));
  autoUpdater.on('update-downloaded', (info: unknown) => sendUpdaterEvent('update-downloaded', info));
  autoUpdater.on('error', (err: Error | null | undefined) => {
    log.error('[updater] Error:', err?.message || String(err));
    emit('updater-event', 'error', { message: err?.message || String(err) });
  });
}
const {
  getMeta, getAllMeta, toggleStar, setPinnedOrder, setName, setArchived,
  isCachePopulated, getAllCached, getCachedByFolder, getCachedSession, upsertCachedSessions,
  updateCachedAiTitle,
  deleteCachedSession, deleteCachedFolder,
  getFolderMeta, getAllFolderMeta, setFolderMeta,
  upsertSearchEntries, updateSearchTitle, deleteSearchSession, deleteSearchFolder, deleteSearchType,
  searchByType, isSearchIndexPopulated, searchFtsRecreated,
  getSetting, setSetting, deleteSetting,
  copySessionAssignment, moveSessionAssignment, rekeyPlanLinks, rekeySessionLaunch,
  closeDb,
} = require('./db') as DbModule;
const dbModule = require('./db') as DbModule;

const { createSettingsPatcher, keepOneHarnessOn } = require('./settings-patch') as typeof import('./settings-patch');
const { createWindowTheme } = require('./window-theme') as typeof import('./window-theme');
const SettingsModel = require('../../shared/src/settings-model') as typeof import('../../shared/src/settings-model');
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
// The answers of side questions (/btw) our hook saves, in the projects folder.
const sideAnswersFile = () => path.join(projects.projectsRoot(), ANSWERS_FILE_NAME);
// A side question changes no transcript: the open chats are told to read again.
const sideQuestions = sideQuestionReader(() => claudeAccounts.each(id => (id === 'default' ? PROMPT_HISTORY_PATH : claudeAccounts.historyFile(id))).map(entry => entry.path), () => notifyRendererProjectsChanged('sessions'), 2000, sideAnswersFile);
const MAX_BUFFER_SIZE = 256 * 1024;

// Active PTY sessions
const activeSessions = new Map<string, MainSession>();
let mainWindow: BrowserWindowType | null = null;
// The app theme as the main process needs it (window-theme.js), applied again
// when it changes, here or from a phone.
const windowTheme = createWindowTheme({ getSetting, nativeTheme });
addSink((channel, args) => {
  if (channel === 'global-settings-changed' && (args[0] as { changed?: string[] } | undefined)?.changed?.includes('appTheme')) windowTheme.apply();
});
// The desktop window receives every event; see broadcast.js.
addSink((channel, args) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  // Not the output of a session shown in a window of its own (session-windows.js).
  if (sessionWindows.routesAway(channel, args)) return;
  mainWindow.webContents.send(channel, ...args);
});
let appIsQuitting = false;

function createWindow() {
  // Restore saved window bounds
  const savedBounds = (getSetting('global') as GlobalSettings | null)?.windowBounds;
  let bounds = { width: 1400, height: 900 };

  let restorePosition: { x: number; y: number } | null = null;
  if (savedBounds && savedBounds.width && savedBounds.height) {
    bounds.width = savedBounds.width;
    bounds.height = savedBounds.height;

    // Only restore position if it's on a visible display
    if (savedBounds.x != null && savedBounds.y != null) {
      const displays = screen.getAllDisplays();
      const onScreen = displays.some(d => {
        const b = d.bounds;
        return savedBounds.x! >= b.x - 100 && savedBounds.x! < b.x + b.width &&
               savedBounds.y! >= b.y - 100 && savedBounds.y! < b.y + b.height;
      });
      if (onScreen) {
        restorePosition = { x: savedBounds.x, y: savedBounds.y };
      }
    }
  }

  // A build with a name of its own (Axiboard) shows that name as the window
  // title too; a dev run is called "axiboard" (package.json) and keeps
  // the usual title.
  const windowTitle = app.name && app.name !== 'axiboard' ? app.name : 'Axiboard';
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 800,
    minHeight: 500,
    title: windowTitle,
    // The app theme's background before the page paints (window-theme.js).
    ...windowTheme.options(),
    icon: appPaths.asset('build', 'icon.png'),
    webPreferences: {
      preload: appPaths.preload(),
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      // A pull request's page on GitHub, in a panel (web-page.js checks every one).
      webviewTag: true,
    },
  });
  windowTheme.track(mainWindow);
  // index.html's <title> would rename the window back to "Axiboard".
  if (windowTitle !== 'Axiboard') mainWindow.on('page-title-updated', (event) => event.preventDefault());

  // Set position after creation to prevent macOS from clamping size
  if (restorePosition) {
    mainWindow.setBounds({ ...restorePosition, width: bounds.width, height: bounds.height });
  }

  mainWindow.loadFile(appPaths.page('index.html'));
  // The windows of their own that were open when it closed come back once
  // the main window is there.
  mainWindow.webContents.once('did-finish-load', restoreOpenWindows);

  // Open external links in the system browser instead of a child BrowserWindow.
  // The one window the page may open is the sidebar's own (sidebar-window.js).
  mainWindow.webContents.setWindowOpenHandler((details): WindowOpenHandlerResponse => {
    const sidebarOpen = sidebarWindow.openHandler(details);
    if (sidebarOpen) return sidebarOpen as WindowOpenHandlerResponse;
    const { url } = details;
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('did-create-window', (win, details) => sidebarWindow.adopt(win, details));
  // A page loaded again starts with its sidebar at home: the old window goes.
  mainWindow.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) sidebarWindow.close();
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow!.webContents.getURL()) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    }
  });
  // Override window.open so xterm WebLinksAddon's default handler (which does
  // window.open() then sets location.href) routes through our IPC instead of
  // creating a child BrowserWindow.
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow!.webContents.executeJavaScript(`
      window.open = function(url) {
        if (url && /^https?:\\/\\//i.test(url)) { window.api.openExternal(url); return null; }
        const proxy = {};
        Object.defineProperty(proxy, 'location', { get() {
          const loc = {};
          Object.defineProperty(loc, 'href', {
            set(u) { if (/^https?:\\/\\//i.test(u)) window.api.openExternal(u); }
          });
          return loc;
        }});
        return proxy;
      };
      void 0;
    `);
  });

  // Prevent Cmd+R / Ctrl+Shift+R from reloading the page (Chromium built-in).
  // Ctrl+R alone on macOS is NOT a reload shortcut and must pass through to xterm
  // for reverse-i-search.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    if (key === 'r' && input.meta) event.preventDefault();
    if (key === 'r' && input.control && input.shift) event.preventDefault();
  });

  // Save window bounds on move/resize (debounced)
  let boundsTimer: ReturnType<typeof setTimeout> | null = null;
  const saveBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
      const b = mainWindow.getBounds();
      const global = (getSetting('global') || {}) as GlobalSettings;
      global.windowBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
      setSetting('global', global);
    }, 500);
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);

  // Also save immediately before close (debounce may not have flushed)
  mainWindow.on('close', () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    if (!mainWindow!.isMinimized()) {
      const b = mainWindow!.getBounds();
      const global = (getSetting('global') || {}) as GlobalSettings;
      global.windowBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
      setSetting('global', global);
    }
  });
  // With remote access on, closing on macOS only hides the window.
  keepWindowOnClose(mainWindow, {
    platform: process.platform,
    keepAlive: () => remoteServer.status().running,
    isQuitting: () => appIsQuitting,
    onVisibility: (visible) => {
      sidebarWindow.followMainWindow();
      emit('window-visibility', visible);
    },
  });

  mainWindow.on('closed', () => {
    // On macOS the app stays alive in the dock after the last window closes.
    // Kill all running PTY processes so orphaned `claude` processes don't
    // accumulate in the background with no way for the user to interact.
    // Sessions in herdr-core are meant to outlive the window: they keep
    // running and stay attached, and the next window picks them up.
    for (const [id, session] of activeSessions) {
      if (session.pty?.detach) continue;
      if (!session.exited) {
        stoppedSessions.add(session);
        try { session.pty.kill(); } catch {}
      }
      activeSessions.delete(id);
    }
    taskManager.shutdown();
    // They close with the main window, and open again with the next one.
    freezeOpenWindows();
    for (const win of [...toolWindows.values(), ...projectWindows.values(), ...compareWindows, ...fileWindows, ...changesWindows.values(), ...viewerFileWindows, ...webWindows.keys(), ...commandsWindows.values()] as { isDestroyed(): boolean; close(): void }[]) if (!win.isDestroyed()) win.close();
    sessionWindows.closeAll();
    sidebarWindow.close();
    mainWindow = null;
  });
}

/** The explicit way out for sessions that would otherwise outlive Axiboard in herdr-core. */
async function quitStoppingSessions() {
  const running = [...new Set(activeSessions.values())].filter(s => !s.exited);
  if (running.length) {
    const { response } = await dialog.showMessageBox((mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined) as BrowserWindowType, {
      type: 'warning',
      buttons: ['Stop All and Quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: `Stop ${running.length} running session${running.length === 1 ? '' : 's'} and quit?`,
      detail: hcEngine ? 'A plain Quit leaves them running in herdr-core, to pick up on the next start.' : 'Quitting stops them either way.',
    });
    if (response !== 0) return;
    const stops = running.map(session => {
      session.stopRequested = true;
      try { return session.pty.kill(); } catch { return null; }
    });
    // hc ends them on its side; wait for the requests to go out before the connection closes.
    await Promise.race([Promise.allSettled(stops), new Promise(r => setTimeout(r, 3000))]);
  }
  app.quit();
}

/** Licenses… in the app menu: the main window shows them (licenses-dialog.js). */
function showLicenses() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    showWindow(mainWindow);
    mainWindow.webContents.send('show-licenses');
    return;
  }
  createWindow();
  mainWindow!.webContents.once('did-finish-load', () => mainWindow!.webContents.send('show-licenses'));
}

function buildMenu() {
  app.setAboutPanelOptions({ applicationName: 'Axiboard', applicationVersion: app.getVersion(), ...ABOUT });
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Licenses…', click: () => showLicenses() },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit and Stop All Sessions…', click: () => { quitStoppingSessions(); } },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Session cache helpers ---

const { deriveProjectPath } = claudeHarness;

// Session cache → session-cache.js
const sessionCache = require('./session-cache') as typeof import('./session-cache');
const { SessionIndexer } = require('./session-indexer') as SessionIndexerModule;
const sessionIndexer = new SessionIndexer({
  projectsDir: PROJECTS_DIR,
  onStatus: (text, type) => sessionCache.sendStatus(text, type),
  onChanged: () => sessionCache.notifyRendererProjectsChanged('sessions'),
  onError: err => log.error('[indexer]', err),
});
sessionCache.init({
  indexer: sessionIndexer,
  PROJECTS_DIR,
  claudeRoots: () => claudeAccounts.projectsRoots().map(({ root }) => root),
  activeSessions,
  log,
  db: {
    deleteCachedFolder, getCachedByFolder, getCachedSession, upsertCachedSessions, deleteCachedSession,
    deleteSearchFolder, deleteSearchSession, upsertSearchEntries,
    setFolderMeta, getAllFolderMeta, getAllMeta, getAllCached, getSetting, setSetting, getMeta, setName,
    updateCachedAiTitle, updateSearchTitle,
  },
});
const { refreshFolder, reconcileCacheFromFilesystem, buildProjectsFromCache,
        notifyRendererProjectsChanged, sendStatus, populateCacheViaWorker,
        refreshHarnessTitles, initializeHiddenProjectTimestamps } = sessionCache;

// --- Projects (a piece of work with a folder on disk) ---
const projects = require('./projects') as typeof import('./projects');
const repoScan = require('./repo-scan') as typeof import('./repo-scan');
projects.init({
  db: dbModule,
  log,
  buildProjectsFromCache: buildProjectsFromCache as unknown as Parameters<typeof projects.init>[0]['buildProjectsFromCache'],
  notifyRendererProjectsChanged,
  isHarnessId: (id) => allHarnesses().some(h => h.id === id),
  plansDir: PLANS_DIR,
  isClaudeAccount: id => claudeAccounts.has(id),
  claudePlanDirs: () => claudePlanDirs(),
});
// --- Git Graph tab: service + SSRF-safe avatar cache ---
const gitGraphService = require('./git-graph-service') as typeof import('./git-graph-service');
const repoWebUrl = require('./repo-web-url') as typeof import('./repo-web-url');
const gitGraphAvatars = require('./git-graph-avatars') as typeof import('./git-graph-avatars');
// What of the Git Graph a paired phone may use.
require('./remote-git-graph');
// What of the Worktrees tab a paired phone may use.
require('./remote-worktrees');
require('./remote-knowledge');
// The prompt improver and its settings, for a paired phone.
require('./remote-prompt-improver');
// The global settings and CBM's settings, for a paired phone.
require('./remote-settings');
// What of the Pull Requests tab a paired phone may use.
require('./remote-pull-requests');
// What of the Actions view a paired phone may use (not the downloads).
require('./remote-actions');
// What of the Task Manager a paired phone may use.
const { isOwner: isProcessOwner } = require('./remote-process-usage') as typeof import('./remote-process-usage');
// Mirrors db.js's own DATA_DIR resolution (AXIBOARD_DATA_DIR override,
// else ~/.axiboard) without depending on db.js's internals.
const GIT_GRAPH_DATA_DIR = process.env.AXIBOARD_DATA_DIR
  ? path.resolve(process.env.AXIBOARD_DATA_DIR)
  : path.join(os.homedir(), '.axiboard');
gitGraphAvatars.init({
  dataDir: path.join(GIT_GRAPH_DATA_DIR, 'git-graph-avatars'),
  log,
});
gitGraphService.init({ db: dbModule, log, send: emit });
require('./pull-requests').init({ log });

// Up to 1.4 a project's plan was plan.md, plan-tracker.md and todos.md in its
// folder. Move each project's into the database once (plan-migration.ts, with
// a backup), before the briefs below get the rules of the plan tools.
try { projects.migrateAllPlans(); } catch (err) { log.error('[projects] plan move failed:', (err as Error)?.message || String(err)); }
// An upgrade can change the working rules in the brief. Bring every project's
// managed blocks up to date once at startup; unchanged files are not written.
projects.syncAllProjectBriefs().catch(err => log.error('[projects] brief sync failed:', err?.message || String(err)));
// Watch every project folder for the plan files a session with the old rules
// still writes (they are read into the database) and for the note.
projects.initPlanWatch({ activeSessions, send: emit });

// --- IPC: projects and tracks (ipc/projects.ts) ---
// The folder picker, a project added, hidden, made, changed or deleted, its
// icon and folders, a session's place, the tracks and the projects' lists.
// main.js's state is read through these getters when a window or a phone asks.
require('./ipc/projects').register(ipcMain, {
  get activeSessions() { return activeSessions; }, get BrowserWindow() { return BrowserWindow; },
  get buildProjectsFromCache() { return buildProjectsFromCache; }, get console() { return console; }, get dbModule() { return dbModule; },
  get deleteCachedFolder() { return deleteCachedFolder; }, get deleteSearchFolder() { return deleteSearchFolder; },
  get deleteSetting() { return deleteSetting; }, get dialog() { return dialog; }, get encodeProjectPath() { return encodeProjectPath; },
  get fs() { return fs; }, get getSetting() { return getSetting; }, get guarded() { return guarded; },
  get hasPendingLaunches() { return hasPendingLaunches; }, get isCachePopulated() { return isCachePopulated; },
  get isSearchIndexPopulated() { return isSearchIndexPopulated; }, get LAST_ADDED_FOLDER_KEY() { return LAST_ADDED_FOLDER_KEY; },
  get log() { return log; }, get mainWindow() { return mainWindow; },
  get notifyRendererProjectsChanged() { return notifyRendererProjectsChanged; }, get opencodeTools() { return opencodeTools; },
  get path() { return path; }, get pickerStartFolder() { return pickerStartFolder; },
  get populateCacheViaWorker() { return populateCacheViaWorker; }, get projectFolderPaths() { return projectFolderPaths; },
  get projects() { return projects; }, get PROJECTS_DIR() { return PROJECTS_DIR; },
  get reconcileCacheFromFilesystem() { return reconcileCacheFromFilesystem; }, get refreshFolder() { return refreshFolder; },
  get renderProjectIcon() { return renderProjectIcon; }, get sessionIndexer() { return sessionIndexer; },
  get setSetting() { return setSetting; }, get sweepPendingLaunches() { return sweepPendingLaunches; },
  get trustFolders() { return trustFolders; }, get trustingNewFolders() { return trustingNewFolders; },
});

// --- IPC: projects ---
// Every mutating handler notifies the renderer itself (projects.js), so both
// the Sessions and the Projects tab refresh from one event.
// --- Claude Code's trust in the attached folders (claude-trust.js) ---
// Attaching a folder to a project is the user's consent to Claude Code working
// there, so it is recorded once instead of Claude asking in every session.
const claudeTrust = require('./claude-trust') as typeof import('./claude-trust');

function projectFolderPaths(projectId: string): string[] {
  try { return dbModule.listProjectFolders(projectId).map(f => f.path); } catch { return []; }
}

function trustFolders(folders: unknown[] | null | undefined) {
  const list = [...new Set((folders || []).filter(Boolean))] as string[];
  if (!list.length) return;
  void recordFolderTrust(list);
}

/**
 * The config of each Claude account that has one, ~/.claude's always: the
 * user's answer about a folder is one, whatever account a session there has.
 */
function claudeConfigFiles(): string[] {
  return claudeAccounts.each(id => claudeAccounts.configFile(id)).filter(({ id, path: file }) => id === 'default' || fs.existsSync(file)).map(entry => entry.path);
}

/** Record the trust in every account's config. Never throws. */
async function recordFolderTrust(folders: string[]) {
  for (const file of claudeConfigFiles()) {
    const result = await claudeTrust.recordTrust(folders, { file }) as { error?: string; keys?: string[] };
    if (result.error) log.warn(`[trust] could not record Claude Code's trust: ${result.error}`);
    else if (result.keys!.length) log.info(`[trust] Claude Code now trusts ${result.keys!.join(', ')}`);
  }
}

/** Wrap a handler taking a project id first: trust the folders it added to that project. */
function trustingNewFolders<A extends unknown[], R>(fn: (id: string, ...args: A) => R) {
  return async (id: string, ...args: A): Promise<Awaited<R>> => {
    const before = new Set(projectFolderPaths(id));
    const result = await fn(id, ...args);
    if (!(result as { error?: unknown } | null | undefined)?.error) trustFolders(projectFolderPaths(id).filter(p => !before.has(p)));
    return result;
  };
}

// One question at a time: two sessions started together share the answer.
let folderTrustQueue: Promise<unknown> = Promise.resolve();

/**
 * Before a session with attached folders Claude Code does not trust yet, ask
 * once whether to trust them. Never blocks the launch on an error.
 */
function confirmFolderTrust(win: BrowserWindowType | null | undefined, dirs: string[]) {
  const run = folderTrustQueue.then(async () => {
    const perAccount = await Promise.all(claudeConfigFiles().map(file => claudeTrust.untrustedFolders(dirs, { file })));
    const untrusted = [...new Set(perAccount.flat())];
    if (!untrusted.length) return;
    const shown = untrusted.slice(0, 8).map(d => `• ${d}`);
    if (untrusted.length > shown.length) shown.push(`+ ${untrusted.length - shown.length} more`);
    const options = {
      type: 'question' as const,
      buttons: ['Trust and Start', 'Start Without Trusting'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      message: untrusted.length === 1
        ? 'Trust this attached folder for Claude Code?'
        : `Trust these ${untrusted.length} attached folders for Claude Code?`,
      detail: `${shown.join('\n')}\n\nClaude Code asks about attached folders it does not trust in every new session. Trusting them here records the answer once, as starting Claude Code in each folder and trusting it would, and the session starts without asking.`,
    };
    const { response } = win && !win.isDestroyed()
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options);
    if (response !== 0) return;
    await recordFolderTrust(untrusted);
  }).catch((err) => log.warn('[trust] check failed', err));
  folderTrustQueue = run;
  return run;
}

function guarded<A extends unknown[]>(fn: (...args: A) => unknown) {
  return async (_event: unknown, ...args: A) => {
    try { return await fn(...args); } catch (err) {
      log.error('[projects]', err);
      return { error: (err as Error).message };
    }
  };
}

/** guarded, for a handler that needs the window that asked (a dialog's parent). */
function guardedEvent<E, A extends unknown[]>(fn: (event: E, ...args: A) => unknown) {
  return async (event: E, ...args: A) => {
    try { return await fn(event, ...args); } catch (err) {
      log.error('[projects]', err);
      return { error: (err as Error).message };
    }
  };
}
// A phone sends the picked file itself: the icon is made here, then kept like the window's.
const renderProjectIcon = require('./project-icon-render').createIconRenderer({ BrowserWindow });
// Scheduled tasks (ipc/schedules.ts). The tick that fires them is startScheduleTicker below.
require('./ipc/schedules').register(ipcMain, { guarded }, () => ({ projects }));
// The Git tab and the Git Graph tab (ipc/git.ts).
require('./ipc/git').register(ipcMain, { guarded }, () => ({
  projects, repoWebUrl, repoScan, gitGraphService, gitGraphAvatars, shell, dialog, mainWindow, path,
}));
// --- IPC: Pull Requests tab (pull-requests.js, through the GitHub CLI) ---
require('./ipc/github').register(ipcMain, { guarded, guardedEvent }, () => ({
  projects, dialog, BrowserWindow, mainWindow, shell,
}));
// A project's files, its Preload tab and its plan (ipc/project-files.ts).
require('./ipc/project-files').register(ipcMain, { guarded }, () => ({ projects, emit, openPath: (dir: string) => shell.openPath(dir) }));

// --- IPC: Worktrees tab ---
// worktrees.js checks every path against the project's repositories itself.
const worktrees = require('./worktrees') as typeof import('./worktrees');
worktrees.init({ db: dbModule, log, projects });
// The tab's new worktree, and the one an agent's start_session asks for
// (session-control.js): attached, it is trusted as any folder the user attaches.
const createProjectWorktree = trustingNewFolders((id: string, spec?: Parameters<typeof worktrees.createWorktree>[1] | null) => worktrees.createWorktree(id, spec || {}));
require('./ipc/worktrees').register(ipcMain, { guarded, trustingNewFolders, createProjectWorktree }, () => ({ worktrees }));

// --- IPC: Node Knowledge tab (codebase-memory-mcp) ---
// knowledge.js checks every folder against the project and fills in the CBM
// project name itself; cbm-client.js is the app's one MCP session with CBM.
const cbmLocator = require('./cbm-locator') as CbmLocatorModule;
const { createCbmClient } = require('./cbm-client') as CbmClientModule;
const knowledge = require('./knowledge') as KnowledgeModule;
const cbmClient = createCbmClient({
  locate: () => cbmLocator.locateCbm({ configured: knowledge.globalSettings().binaryPath }),
  env: () => buildPtyEnv(process.env),
  // CBM indexes the folder an MCP session starts in (auto_index). The app's own
  // session starts in the home folder, which CBM never indexes, so no graph of
  // an app folder is made (sessionLaunch still writes its configs in userData/cbm).
  cwd: () => os.homedir(),
  log,
  clientInfo: { name: 'axiboard', version: app.getVersion() },
});
knowledge.init({
  db: dbModule, log, projects, client: cbmClient, emit,
  watchRepo: (dir) => gitGraphService.ensureRepoWatch(dir),
  syncBrief: (id) => projects.syncProjectBrief(id),
  cbmDir: () => path.join(app.getPath('userData'), 'cbm'),
  // What the app added to OpenCode's service for those folders goes (opencode-tools.js).
  onGraphOff: (_projectId, folders, kept) => opencodeTools.graphOff(folders, kept),
});
// Projects with the code graph on get a "Code graph" section in their managed block.
projects.addBriefSection((id) => knowledge.briefSection(id));
// A new project starts with the graph on; a folder that joins such a project is indexed (a worktree
// as a graph of its own, which it loses when it leaves).
projects.onProjectCreated((event) => knowledge.projectCreated(event));
projects.onFolderChange((event) => knowledge.folderChanged(event));
// A deleted project's folder keeps its files but loses its graph (when no other project has it).
projects.onProjectDeleted((event) => { knowledge.projectDeleted(event).catch((err) => log.warn('[knowledge] project deleted', err.message)); });
addSink((channel, args) => {
  if (channel === 'git-graph-repo-changed' && typeof args[0] === 'string') knowledge.scheduleRefresh(args[0]);
});

// --- The editor's language servers (lsp/) ---
// Started for a file inside a project's folders, when that project has the
// server on (its Settings tab) and the server is installed on this computer:
// nothing is downloaded. One process per window, folder and server
// (lsp/manager.js), spoken to by the window's editors over lsp-send /
// lsp-message.
const { createProjectServers } = require('./lsp/project-servers') as typeof import('./lsp/project-servers');
const { createLspManager } = require('./lsp/manager') as typeof import('./lsp/manager');
const lspLocate = require('./lsp/locate') as typeof import('./lsp/locate');
function lspDataDir() {
  const dir = path.join(app.getPath('userData'), 'lsp');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return dir;
}
// The app's switch (Settings › Editor, "Language servers"): off, no server starts anywhere.
function languageServersOn() {
  return ((getSetting('global') || {}) as GlobalSettings).languageServers !== false;
}
const lspProjects = createProjectServers({
  db: dbModule,
  log,
  locate: server => lspLocate.locateServer(server, { root: '', dataDir: lspDataDir() }),
});
const lspManager = createLspManager({
  projectServers: lspProjects,
  locate: (server, context) => lspLocate.locateServer(server, context),
  send: (ownerId, channel, ...args) => {
    const target = webContents.fromId(ownerId);
    if (target && !target.isDestroyed()) target.send(channel, ...args);
  },
  log,
  dataDir: lspDataDir(),
  env: async () => ({ ...buildPtyEnv(process.env), PATH: lspLocate.serverPath({ login: await lspLocate.loginPath() }) }),
  isOn: languageServersOn,
});
// A window's servers stop with it.
const lspOwners = new Set<number>();
function watchLspOwner(sender: Electron.WebContents | null | undefined) {
  if (!sender || lspOwners.has(sender.id)) return;
  const id = sender.id;
  lspOwners.add(id);
  sender.once('destroyed', () => { lspOwners.delete(id); lspManager.closeOwner(id); });
}
// A folder that joins a project turns on the servers of the languages it has
// (with the switch off it is looked at later, the first time a server is needed).
projects.onFolderChange((event) => {
  if (event.change !== 'attached' || !event.folder?.path || !languageServersOn()) return;
  lspProjects.ensureDetected(event.projectId, [event.folder.path]).catch(err => log.warn(`[lsp] detection failed: ${err.message}`));
});
// The language servers' and the editor's handlers (ipc/lsp.ts).
require('./ipc/lsp').register(ipcMain, { guarded, guardedEvent }, () => ({
  lspManager, lspProjects, watchLspOwner, languageServersOn, settingsPatcher, lspEdits, formatter, findDefinitionInGraph, knowledge,
  BrowserWindow, mainWindow, dialog, log,
}));
// A rename's edits to files no editor has open, written here (only inside a project's folders).
const lspEdits = require('./lsp/apply-edits') as typeof import('./lsp/apply-edits');
// Format Document and Format Selection (formatter.js): the project's Prettier, else the app's.
const { createFormatter } = require('./formatter') as typeof import('./formatter');
const formatter = createFormatter({ folderOf: f => lspProjects.folderOf(f), log });
// Go to Definition through the code graph where no language server answers.
const { findDefinitionInGraph } = require('./lsp/graph-definition') as typeof import('./lsp/graph-definition');
// The Node Knowledge tab's handlers (ipc/knowledge.ts).
require('./ipc/knowledge').register(ipcMain, () => ({ knowledge, dialog, mainWindow, log }));
// --- IPC: Claude Code's hooks (ipc/claude-hooks.ts) ---
const sideAnswersHooks = require('./ipc/claude-hooks').register(ipcMain, {
  settingsFiles: () => claudeAccounts.each(id => claudeAccounts.settingsFile(id)).map(entry => entry.path), answersFile: sideAnswersFile,
  execPath: process.execPath, script: appPaths.sideAnswersScript(), isPackaged: !!app.isPackaged,
});

// --- IPC: get-projects ---
// The browser and the file manager (ipc/shell.ts).
require('./ipc/shell').register(ipcMain, () => ({ log, shell, path, fs, revealFile }));

// --- IPC: the app (ipc/app.ts) ---
// The clipboard, the unsaved-changes question, the plans, the stats and the
// CLIs' usage, the memories, the opened files, the app's version, the licences
// and the updater. main.js's state is read through these getters when a window
// asks.
require('./ipc/app').register(ipcMain, {
  get app() { return app; }, get autoUpdater() { return autoUpdater; }, get BrowserWindow() { return BrowserWindow; },
  get CLAUDE_DIR() { return CLAUDE_DIR; }, get cleanPtyEnv() { return cleanPtyEnv; }, get clipboard() { return clipboard; },
  get codexAuth() { return codexAuth; }, get console() { return console; }, get dbModule() { return dbModule; },
  get DEFAULT_HARNESS() { return DEFAULT_HARNESS; }, get deleteSearchType() { return deleteSearchType; },
  get deriveProjectPath() { return deriveProjectPath; }, get describeOpenedFilesState() { return describeOpenedFilesState; },
  get dialog() { return dialog; }, get fetchAndTransformUsage() { return fetchAndTransformUsage; },
  get folderToShortPath() { return folderToShortPath; }, get fs() { return fs; }, get getSetting() { return getSetting; },
  get harnessEnabled() { return harnessEnabled; }, get indexOpenedFiles() { return indexOpenedFiles; },
  get licenseDocuments() { return licenseDocuments; }, get linkPlans() { return linkPlans; }, get log() { return log; },
  get mainWindow() { return mainWindow; }, get openedFiles() { return openedFiles; }, get os() { return os; }, get path() { return path; },
  get PLANS_DIR() { return PLANS_DIR; }, get projectResolver() { return projectResolver; }, get projects() { return projects; },
  get PROJECTS_DIR() { return PROJECTS_DIR; }, get pty() { return pty; }, get readOpenedFilesState() { return readOpenedFilesState; },
  get readPlans() { return readPlans; }, get refreshStatsCache() { return refreshStatsCache; },
  get resolveShell() { return resolveShell; }, get runStatsCommand() { return runStatsCommand; },
  get saveOpenedFilesState() { return saveOpenedFilesState; }, get scanMdFiles() { return scanMdFiles; },
  get SETTING_DEFAULTS() { return SETTING_DEFAULTS; }, get shellArgs() { return shellArgs; },
  get STATS_CACHE_PATH() { return STATS_CACHE_PATH; },
  get claudeAccounts() { return claudeAccounts; }, get claudeAccountPrefix() { return claudeAccountPrefix; },
  get upsertSearchEntries() { return upsertSearchEntries; },
});

// --- IPC: MCP bridge ---
// The plans and the opened files counted, for the sidebar's icons and a phone's tabs.
(require('./ipc/sidebar-counts') as import('./ipc/sidebar-counts-types').SidebarCountsModule).register(ipcMain, () => ({ claudeAccounts, readOpenedFilesState }));
// The diff answers, and files as the panels, the editor and the Files tab use them (ipc/files.ts).
require('./ipc/files').register(ipcMain, () => ({
  resolvePendingDiff, resolveTerminalFiles, resolveDocumentLink, openFileExternally, shell, BrowserWindow, ShareMenu, shareFile,
  readPreviewFile, stagedVersion, listProjectDirectory, manageProjectEntry, dialog, mainWindow, path, drafts, trashProjectEntries,
  FileSelection, createProjectEntry, duplicateProjectEntry, pasteProjectEntry, fileTimeline, resolveProjectEntry, fs, execFile,
  projectSearch, readProjectFile,
}));

// ── Unsaved edits (file-drafts.js) ───────────────────────────────────
// What an editor holds and has not saved is written here as it is typed, so
// closing a view, a window or the app loses nothing. Synchronous: a window
// that closes writes its last keys before it goes. Every other window with the
// same file open follows, so one file has one unsaved text.
const drafts = createDraftStore({ dir: path.join(dbModule.DATA_DIR, 'drafts') });

// What the editors keep unsaved, read, dropped and listed (ipc/drafts.ts).
require('./ipc/drafts').register(ipcMain, () => ({ drafts, BrowserWindow, log }));

// A window whose unsaved text could not be kept (viewer-panel.js stops its
// unload): asked before it is lost.
let discardUnkeptDrafts = false;

function confirmLosingDrafts(win: BrowserWindowType | null) {
  const options = {
    type: 'warning' as const,
    message: 'Your unsaved changes could not be kept',
    detail: 'Axiboard could not write a copy of them. Keep it open and save the files, or they are lost.',
    buttons: ['Keep Open', 'Close Anyway'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const response = win && !win.isDestroyed() ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options);
  return response === 1;
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-prevent-unload', (event) => {
    // A web page shown inside the app keeps its own question.
    if (contents.getType() !== 'window') return;
    // preventDefault here lets the window go, against the page's wish to stay.
    if (discardUnkeptDrafts || confirmLosingDrafts(BrowserWindow.fromWebContents(contents))) event.preventDefault();
    else appIsQuitting = false;
  });
});

// ── File Watching (for viewer panels) ────────────────────────────────
// The files the viewer panels follow (app/file-watch.ts). main.js's state is
// read when a window asks and when a file changes.
require('./app/file-watch').register(ipcMain, () => ({ path, fs, emit, setTimeout, clearTimeout }));

// --- IPC: refresh-stats ---

// --- IPC: get-memories ---
function folderToShortPath(folder: string) {
  // Convert "-Users-me-dev-my-app" → "dev/my-app"
  const parts = folder.replace(/^-/, '').split('-');
  const meaningful = parts.filter(Boolean);
  return meaningful.slice(-2).join('/');
}

/** Scan a directory for .md files (non-recursive). Returns array of { filename, filePath, modified }. */
function scanMdFiles(dir: string) {
  const results: { filename: string; filePath: string; modified: string }[] = [];
  try {
    if (!fs.existsSync(dir)) return results;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isFile() && e.name.endsWith('.md')) {
        const fp = path.join(dir, e.name);
        const content = fs.readFileSync(fp, 'utf8').trim();
        if (content) {
          const stat = fs.statSync(fp);
          results.push({ filename: e.name, filePath: fp, modified: stat.mtime.toISOString() });
        }
      }
    }
  } catch {}
  return results;
}

// --- IPC: the Files tab's opened and pinned files (opened-files.js) ---
// Opened: files dropped on the sidebar (files-drop.js). Pinned: any file of
// the tab, kept at its top in the order the user gives. Its project groups
// can be pinned the same way.
const readOpenedFilesState = () => openedFiles.normalizeOpenedFiles(getSetting(openedFiles.OPENED_FILES_SETTING));

function describeOpenedFilesState(state: OpenedFilesState) {
  return openedFiles.describeOpenedFiles(state, { home: os.homedir() });
}

/** The text of the opened files in the search index, as get-memories does for agent files. */
function indexOpenedFiles(state: OpenedFilesState) {
  try {
    deleteSearchType('opened');
    const entries: { id: string; type: string; folder: string | null; title: string; body: string }[] = [];
    for (const { filePath } of state.opened) {
      try {
        if (!['text', 'html'].includes(previewType(filePath))) continue;
        const stat = fs.statSync(filePath);
        if (!isViewableFile(filePath, stat)) continue;
        entries.push({
          id: filePath, type: 'opened', folder: null,
          title: `${path.basename(filePath)} ${path.dirname(filePath)}`,
          body: fs.readFileSync(filePath, 'utf8'),
        });
      } catch {}
    }
    upsertSearchEntries(entries as Parameters<typeof upsertSearchEntries>[0]);
  } catch {}
}

function saveOpenedFilesState(state: OpenedFilesState, { reindex = false }: { reindex?: boolean } = {}) {
  setSetting(openedFiles.OPENED_FILES_SETTING, state);
  if (reindex) indexOpenedFiles(state);
  return describeOpenedFilesState(state);
}

// --- IPC: sessions (ipc/sessions.ts) ---
// The search, the previews and the lists of sessions, a session stopped,
// starred, pinned, renamed, read, launched or archived, its state and notices,
// and the session in front. main.js's state is read through these getters when
// a window or a phone asks.
require('./ipc/sessions').register(ipcMain, {
  get activeSessions() { return activeSessions; }, get conversationBefore() { return conversationBefore; },
  get conversationTail() { return conversationTail; }, get dbModule() { return dbModule; },
  get frontSessionId() { return frontSessionId; }, set frontSessionId(value) { frontSessionId = value; },
  get getCachedSession() { return getCachedSession; }, get getHarness() { return getHarness; },
  get lastAssistantMessage() { return lastAssistantMessage; }, get log() { return log; }, get mainWindow() { return mainWindow; },
  get messageWindows() { return messageWindows; }, get notifyRendererProjectsChanged() { return notifyRendererProjectsChanged; },
  get opencodeTools() { return opencodeTools; }, get readSessionViewerEntries() { return readSessionViewerEntries; },
  get readViewerEntriesSince() { return readViewerEntriesSince; }, get searchByType() { return searchByType; },
  get sessionAlerts() { return sessionAlerts; }, get sessionLauncher() { return sessionLauncher; },
  get sessionNotices() { return sessionNotices; }, get sessionsReady() { return sessionsReady; },
  get sessionStates() { return sessionStates; }, get setArchived() { return setArchived; }, get setName() { return setName; },
  get sideQuestions() { return sideQuestions; },
  get setPinnedOrder() { return setPinnedOrder; }, get STOP_NOT_CONFIRMED() { return STOP_NOT_CONFIRMED; },
  get toggleStar() { return toggleStar; }, get updateSearchTitle() { return updateSearchTitle; },
});

// The overview's search in messages: the ids of the sessions whose first or
// last `n` messages hold the query (message-windows.js, which reads only the
// sessions the full-text index finds), or any of them (`all`).
const messageWindows = require('./message-windows') as typeof import('./message-windows');

// --- IPC: settings (ipc/settings.ts) ---
// A setting read, patched, set or deleted, the global settings as a phone shows
// and saves them, the CLIs, Codex's models, the shell profiles and the settings
// in force for a folder. main.js's state is read through these getters when a
// window or a phone asks.
require('./ipc/settings').register(ipcMain, {
  get allHarnesses() { return allHarnesses; }, get deleteSetting() { return deleteSetting; },
  get disabledHarnessIds() { return disabledHarnessIds; }, get effectiveSettings() { return effectiveSettings; },
  get getHarness() { return getHarness; }, get getSetting() { return getSetting; }, get getShellProfiles() { return getShellProfiles; },
  get harnessSetChanged() { return harnessSetChanged; }, get keepOneHarnessOn() { return keepOneHarnessOn; },
  get launchableHarnessIds() { return launchableHarnessIds; }, get log() { return log; }, get opencodeTools() { return opencodeTools; },
  get projects() { return projects; }, get setSetting() { return setSetting; }, get SETTING_DEFAULTS() { return SETTING_DEFAULTS; },
  get SettingsModel() { return SettingsModel; }, get settingsPatcher() { return settingsPatcher; },
  get terminalEngineStatus() { return terminalEngineStatus; },
});

// Something was switched on or off. Watchers follow the new set, and a
// reconcile picks up whatever a newly-enabled harness did while it was
// being ignored — incremental, because its cached rows were kept and the
// folder mtime gate re-reads only what actually changed.
function harnessSetChanged() {
  stopHarnessWatchers();
  startHarnessWatchers();
  restartProjectsWatcher();
  try { reconcileCacheFromFilesystem(); } catch (err) { log.error('[harness-toggle]', (err as Error).message); }
  notifyRendererProjectsChanged();
  // The status bar quota gauge only re-reads on a 5-minute timer, so
  // without this a switched-off CLI keeps its bars until the next tick.
  emit('harnesses-changed');
}

const launchableHarnessIds = () => allHarnesses().filter(h => h.buildLaunchArgs).map(h => h.id);

// The one patch of the settings (settings-patch.js): the panel and a paired phone save through it.
const settingsPatcher = createSettingsPatcher({
  getSetting,
  // An OpenCode session follows its folder's setting at once (opencode-tools.js).
  setSetting: (key, value) => {
    setSetting(key, value);
    opencodeTools.settingsChanged();
    if (key === 'global') guardRulesChanged();
  },
  harnessIds: launchableHarnessIds,
  launchableHarnessIds,
  shellProfileIds: () => getShellProfiles().map(p => p.id),
  onHarnessesChanged: harnessSetChanged,
  // Off: every server stops; every window hears it (its editors let their servers go, or ask again when on).
  onLanguageServers: async (on) => {
    if (!on) await lspManager.stopAll();
    for (const target of webContents.getAllWebContents()) {
      if (!target.isDestroyed()) target.send('language-servers-changed', !!on);
    }
  },
  emit,
  log,
});

// --- Scheduled tasks ---

// The values a setting has until it is saved (app/setting-defaults.ts).
const { SETTING_DEFAULTS } = require('./app/setting-defaults') as typeof import('./app/setting-defaults');

// --- Harness enablement ---
//
// A disabled harness is not scanned, not watched, not listed as something to
// start, and its sessions are hidden. Its cached rows are deliberately KEPT:
// re-enabling then costs an incremental reconcile rather than a full re-index,
// and nothing is lost if the toggle was a mistake.
function disabledHarnessIds() {
  const global = (getSetting('global') || {}) as GlobalSettings;
  return new Set(global.disabledHarnesses || []);
}

function harnessEnabled(id: string | null | undefined) {
  return !disabledHarnessIds().has(id || DEFAULT_HARNESS);
}

// --- IPC: command catalog --- (what the CLI of a session understands, for the
// terminal's Commands palette and the phone's sheet; command-catalog.js)
// The docs packed with the app, refreshed at most once a day when a catalog
// is opened (command-docs-refresh.js); Electron's fetch follows the system proxy.
let commandDocs: ReturnType<typeof createDocsRefresher> | null = null;
/** The user's own commands for a Claude session, from its account's folder. */
function scanClaudeOf({ configDir, ...options }: { cwd?: string; addDirs?: string[]; configDir?: string | null }) {
  return scanClaudeLocal({ ...options, ...(configDir === undefined ? {} : { env: { ...process.env, CLAUDE_CONFIG_DIR: configDir ?? undefined } }) });
}
const commandCatalog = createCommandCatalog({
  versionsFor: sessionVersion.versionsFor as CommandCatalogOptions['versionsFor'],
  localScanners: { claude: scanClaudeOf as unknown as CatalogLocalScanner, codex: scanCodexLocal as unknown as CatalogLocalScanner, opencode: scanOpencodeLocal as unknown as CatalogLocalScanner },
  refreshed: (cli) => (commandDocs ? commandDocs.current(cli) : null),
});
commandDocs = createDocsRefresher({
  cacheDir: path.join(app.getPath('userData'), 'command-catalog'),
  fetchImpl: (url, init) => net.fetch(url, init),
  packed: (cli) => commandCatalog.packed(cli),
  // The tag a CLI's own source is read at: the version installed now.
  versionOf: (cli) => sessionVersion.versionsFor({ cli }).installed || null,
  emit,
});

/**
 * What the catalog needs to know of a session, running or not. `hint` is the
 * caller's own idea of the session's CLI, for one main does not know yet (a
 * session that has no transcript row so far).
 */
function commandCatalogContext(sessionId: string, hint: string | null = null) {
  const session = activeSessions.get(sessionId) || null;
  const row = getCachedSession((session && session.realSessionId) || sessionId) || null;
  const isPlainTerminal = !!(session && session.isPlainTerminal) || (!session && hint === 'terminal');
  const account = session?.claudeAccount || (row ? claudeAccounts.idOfFolder(String(row.folder)) : null);
  let transcript: string | null = null;
  if (!isPlainTerminal && row) {
    try { transcript = transcriptPath(row as Partial<SessionRow>); } catch { transcript = null; }
  }
  return {
    runtime: (session && session.runtime) || (row && row.runtime)
      || (hint && commandCatalog.clis().includes(hint) ? hint : null) || DEFAULT_HARNESS,
    isPlainTerminal,
    transcript,
    projectPath: (session && session.projectPath) || (row && row.projectPath) || null,
    addDirs: (session && session.launchAddDirs) || [],
    ...(account && account !== claudeAccounts.fallback() ? { configDir: claudeAccounts.configDir(String(account)) } : {}),
  };
}

// The commands catalog (ipc/commands.ts).
require('./ipc/commands').register(ipcMain, () => ({ commandCatalog, harnessEnabled, commandCatalogContext, commandDocs }));

// --- IPC: prompt improver --- (rewrites the prompt being written to a
// session's CLI with that CLI, or the one chosen in Settings, run once out of
// sight under the user's own sign-in: prompt-improver.js). Its settings are
// `promptImprover` in the global settings (shared's prompt-improver-model).
/** The improver runs with the session's own Claude account, or the one chosen for its project; nothing to say with only one. */
function improverAccountPrefix(shellPath: string, sessionId: string, projectId: string | null) {
  if (claudeAccounts.ids().length < 2) return '';
  const id = ownedSession(sessionId)?.claudeAccount || (projectId && projects.claudeAccountOf(projectId));
  return id && claudeAccounts.has(id) ? claudeAccountPrefix(shellPath, claudeAccounts.configDir(id)) : '';
}
const promptImprover = createPromptImprover({
  getSettings: () => ((getSetting('global') || {}) as GlobalSettings).promptImprover,
  getContext: async (sessionId, hint) => {
    const ctx = commandCatalogContext(sessionId, hint);
    if (ctx.isPlainTerminal) return { isPlainTerminal: true };
    const realId = activeSessions.get(sessionId)?.realSessionId || sessionId;
    const row = getCachedSession(realId) || null;
    const projectPath = ctx.projectPath || os.homedir();
    let catalog: ReturnType<typeof commandCatalog.forSession> = null;
    try { catalog = commandCatalog.forSession(ctx as SessionContext); } catch (err) { log.warn('[prompt-improver] catalog', (err as Error).message); }
    // The same environment files and project variables as the session (open-terminal).
    const projectId = getMeta(realId)?.projectId || getMeta(sessionId)?.projectId || null;
    let envFiles: Awaited<ReturnType<typeof projects.envFilesFor>> = [];
    let projectEnv = {};
    if (projectId) {
      try { envFiles = await projects.envFilesFor(projectId, projectPath); } catch (err) { log.warn('[prompt-improver] env files', (err as Error).message); }
      try {
        const launch = projects.launchContext(projectId, projectPath);
        if (launch && launch.addDirs.length) projectEnv = launch.env || {};
      } catch (err) { log.warn('[prompt-improver] launch context', (err as Error).message); }
    }
    const requested = resolveShell(effectiveShellProfileId(projectPath));
    const profile = isWslShell(requested.path) ? resolveShell('auto') : requested;
    return {
      runtime: ctx.runtime,
      isPlainTerminal: false,
      projectPath,
      project: path.basename(projectPath),
      version: (catalog && catalog.version && ((catalog.version as CatalogVersion).session || (catalog.version as CatalogVersion).installed)) || '',
      entries: (catalog && catalog.entries) || [],
      readEntries: (row ? async () => readViewerEntriesSince(getHarness(row.runtime) as TranscriptHarness, row, 0).entries : null) as (() => Promise<unknown[]>) | undefined,
      launch: { shell: profile.path, extraArgs: [...(profile.args || [])], envFiles, accountPrefix: improverAccountPrefix(profile.path, sessionId, projectId) },
      env: { ...cleanPtyEnv, ...Object.fromEntries(Object.entries(projectEnv).filter(([name]) => !isTokenVar(name))) } as Record<string, string>,
    };
  },
  newOpencodeId: () => (getHarness('opencode') as Harness & { newSessionId(): string }).newSessionId(),
  hideSession: (id) => setArchived(id, 1),
  tmpDir: app.getPath('temp'),
  log,
});

// Its handlers (ipc/prompt-improver.ts).
require('./ipc/prompt-improver').register(ipcMain, () => ({
  promptImprover, PromptImproverModel, getSetting, setSetting, commandCatalog, harnessEnabled, emit,
}));

function effectiveSettings(projectPath: string | null | undefined) {
  const global = (getSetting('global') || {}) as GlobalSettings;
  const project = (projectPath ? (getSetting('project:' + projectPath) || {}) : {}) as ProjectSettings;
  return resolveEffectiveSettings(SETTING_DEFAULTS, global, project);
}

// Task processes deliberately live outside activeSessions. A server can be
// stopped, restarted, or reattached without changing an AI session lifecycle.
const taskManager = createTaskManager({
  baseEnv: cleanPtyEnv,
  getShellProfile: (projectPath) => resolveShell(effectiveSettings(projectPath).shellProfile),
  // A project worktree inherits its source repo's tasks.json.
  resolveWorktreeParent: (projectPath) => projects.worktreeParentFor(projectPath),
  log,
  send: emit,
});

// Their handlers (ipc/tasks.ts).
require('./ipc/tasks').register(ipcMain, () => ({ taskManager }));

// --- IPC: terminals (ipc/terminals.ts) ---
// The running plain terminals, for the renderer to restore, the terminal
// engine, and what is typed into a session's terminal. main.js's state is read
// through these getters when a window asks.
require('./ipc/terminals').register(ipcMain, {
  get activeSessions() { return activeSessions; }, get sessionsReady() { return sessionsReady; },
  get squadDelivery() { return squadDelivery; }, get terminalEngineStatus() { return terminalEngineStatus; },
});

// --- IPC: RAM task manager ---
// What each live session and running task costs, measured over its whole
// process tree (the CLI, its MCP servers, whatever it started), so the heavy
// ones can be found and stopped. Root pids are always looked up here, never
// taken from the renderer.
const processMonitor = createProcessMonitor();

/** The live session behind an id, also under the real id a fork or plan-accept gave it. */
function ownedSession(sessionId: string) {
  let session = activeSessions.get(sessionId);
  if (!session) session = [...activeSessions.values()].find(s => s.realSessionId === sessionId);
  return session && !session.exited ? session : null;
}

/** The transcripts of a Claude project folder, by its key (claude-accounts.ts). */
function transcriptsIn(folder: string): Set<string> {
  try { return new Set(fs.readdirSync(claudeFolderPath(PROJECTS_DIR, folder)).filter(f => f.endsWith('.jsonl'))); } catch { return new Set(); }
}

/** An account was added or forgotten: its conversations come or go, and the windows read the list again. */
function claudeAccountsChanged() {
  notifyRendererProjectsChanged('sessions');
  sideAnswersHooks.accountsChanged();
  restartProjectsWatcher();
  try { reconcileCacheFromFilesystem(); } catch (err) { log.error('[claude-account]', (err as Error).message); }
  emit('claude-accounts-changed', null);
}

// Which account each running Claude session has (app/claude-account-watch.ts).
const accountWatch = require('./app/claude-account-watch').createAccountWatch(() => ({
  accounts: claudeAccounts, DEFAULT_HARNESS, activeSessions, claudeConfigDir: processMonitor.claudeConfigDir, encodeProjectPath,
  transcriptsIn, emit, accountAdded: claudeAccountsChanged, setTimeout, platform: process.platform, log,
}));

// The accounts, for the status bar, the Stats, the menus and the phones (ipc/claude-accounts.ts).
require('./ipc/claude-accounts').register(ipcMain, () => ({
  accounts: claudeAccounts, DEFAULT_HARNESS, frontSessionId, liveSession: ownedSession, liveSessions: () => [...activeSessions.values()].filter(s => !s.exited),
  getCachedSession, listProjects: dbModule.listProjects, listSchedules: dbModule.listSchedules as never,
  indexedFolders: () => getAllFolderMeta().keys(), removeIndexedFolder: (folder: string) => { deleteCachedFolder(folder); deleteSearchFolder(folder); },
  accountsChanged: claudeAccountsChanged, BrowserWindow, mainWindow, dialog, homedir: os.homedir(),
}));

/** One entry per live session and per running task, each with the pid its tree hangs from. */
function processOwners() {
  const owners: ProcessOwner[] = [];
  const seen = new Set();
  for (const [key, session] of activeSessions) {
    if (seen.has(session) || session.exited) continue;
    seen.add(session);
    owners.push({
      kind: 'session',
      id: session.realSessionId || key,
      pid: session.pty?.pid || null,
      type: session.isPlainTerminal ? 'terminal' : 'cli',
      runtime: session.isPlainTerminal ? null : session.runtime || null,
      projectPath: session.projectPath || null,
      startedAt: session._openedAt || null,
      busy: !!session._cliBusy,
      stopRequested: !!session.stopRequested,
    });
  }
  for (const task of taskManager.listProcesses()) {
    owners.push({ kind: 'task', id: `${task.projectPath}\0${task.label}`, type: 'task', ...task });
  }
  return owners;
}

function ownerRootPid(owner: ProcessOwner | null | undefined) {
  if (owner?.kind === 'session') return ownedSession(owner.id)?.pty?.pid || null;
  if (owner?.kind === 'task') {
    return taskManager.listProcesses().find(t => t.projectPath === owner.projectPath && t.label === owner.label)?.pid || null;
  }
  return null;
}

// Programs that host sessions outside the app's own process tree: their own
// memory is Axiboard's too (process-monitor.js usage()).
const TERMINAL_HOSTS = ['herdr-core', 'herdr-core.exe'];

// Free disk space changes slowly, and Windows reads it through PowerShell.
const DISKS_MAX_AGE_MS = 15000;
let diskSpace: { at: number; promise: ReturnType<typeof processMonitor.disks> } | null = null;

function readDisks() {
  if (diskSpace && Date.now() - diskSpace.at < DISKS_MAX_AGE_MS) return diskSpace.promise;
  // On Linux, the filesystems of the projects and of the app, besides home.
  const paths = [(getSetting('global') as GlobalSettings | undefined)?.projectsRoot, app.getAppPath()].filter(Boolean) as string[];
  const promise = processMonitor.disks({ paths }).catch(() => []);
  diskSpace = { at: Date.now(), promise };
  return promise;
}

/**
 * Everything the Task Manager shows: the memory installed and in use on the
 * computer, what Axiboard uses (the app, its terminal host, every session
 * and task), the free space on the disks, and each session and task.
 */
async function measureProcessUsage() {
  const [usage, memory, disks] = await Promise.all([
    processMonitor.usage(processOwners(), { appPid: process.pid, hostNames: TERMINAL_HOSTS }),
    processMonitor.systemMemory(),
    readDisks(),
  ]);
  return {
    platform: process.platform,
    totalMemBytes: memory.totalBytes,
    usedMemBytes: memory.usedBytes,
    // What each memory number is: 'footprint' (macOS), 'rss' or 'working-set'.
    memoryMeasure: usage.measure,
    app: usage.app,
    axiboard: usage.total,
    // { name, mount, totalBytes, freeBytes, primary }, the disk of home and projects first.
    disks,
    owners: usage.owners,
    sampledAt: Date.now(),
  };
}

// The processes', the projects' and the code graphs' usage, for the Task Manager (ipc/process-usage.ts, graph-usage.ts).
require('./ipc/process-usage').register(ipcMain, () => ({ measureProcessUsage, diskUsage }));

// How much disk each project takes with its attached folders (disk-usage.js), and each code graph (graph-usage.ts):
// measured in the background and kept; the Task Manager asks while it is open, and "Measure again" forces a new one.
// listMounts: what "Other files" opens.
const { createDiskUsage } = require('./disk-usage') as typeof import('./disk-usage');
const { registerGraphUsage } = require('./graph-usage') as import('./graph-usage-types').GraphUsageModule;
const measuredProjects = () => dbModule.listProjects().map(p => ({
  id: p.id, name: p.name, root: p.root, status: p.status, folders: dbModule.listProjectFolders(p.id).map(f => f.path),
}));
const diskUsage = createDiskUsage({ listProjects: measuredProjects, listMounts: async () => (await readDisks()).map((disk: { mount: string }) => disk.mount), log });
registerGraphUsage(ipcMain, { listProjects: measuredProjects, client: cbmClient, knowledge, log });

// --- Pages in a window of their own: the Task Manager and Stats (app/page-windows.ts) ---
// And the small window every page of its own opens in, its place, size and
// pin remembered per kind. main.js's state is read when one opens.
const pageWindows = require('./app/page-windows') as typeof import('./app/page-windows');
const { TOOL_WINDOWS } = pageWindows;
const {
  toolWindows, toolWindowSettings, saveToolWindowSettings, openToolWindow, bringForward, createPageWindow, pageWindowPlace, keepPageWindowBounds,
} = pageWindows.createPageWindows(() => ({
  getSetting, setSetting, appPaths, rememberOpenWindows, BrowserWindow, windowTheme, shell, screen,
}));

// --- The sidebar in a window of its own (sidebar-window.js) ---
// From the button beside "Hide sidebar": the main window's page moves the
// sidebar into this window and keeps running it (src/renderer/views/sidebar/undock.tsx).
// It floats above the others until its pin says otherwise.
const sidebarWindow = createSidebarWindow({
  getMainWindow: () => mainWindow,
  isQuitting: () => appIsQuitting,
  // The first time, `fallback` (over the main window) places it.
  savedBounds: (kind, spec, fallback) => {
    const place = toolWindowSettings(kind).width ? null : fallback;
    return pageWindowPlace(kind, spec, { place }) as unknown as ReturnType<SidebarOptions['savedBounds']>;
  },
  keepBounds: keepPageWindowBounds as unknown as SidebarOptions['keepBounds'],
  saveSettings: saveToolWindowSettings,
  bringForward: bringForward as unknown as SidebarOptions['bringForward'],
  openExternal: (url) => shell.openExternal(url).catch(() => {}),
  title: () => `${app.name && app.name !== 'axiboard' ? app.name : 'Axiboard'} · Sidebar`,
  icon: appPaths.asset('build', 'icon.png'),
});
sidebarWindow.register(ipcMain);

// --- A project's tab in a window of its own (app/project-windows.ts) ---
// One window per project and tab, from the button beside each tab of a
// project's page. Its sink is added here; main.js's state is read when one opens.
const projectWindowsModule = require('./app/project-windows') as typeof import('./app/project-windows');
const { PROJECT_WINDOW_TABS, PROJECT_WINDOW_RUN } = projectWindowsModule;
const { projectWindows, openProjectWindow } = projectWindowsModule.createProjectWindows(addSink, () => ({
  bringForward, createPageWindow: createPageWindow as ProjectWindowsDeps['createPageWindow'], appPaths, rememberOpenWindows,
}));

// --- The Git History's Compare, and one file of it, in a window of its own (app/git-windows.ts) ---
// From the History's toolbar, the Compare popup and a file's row. Their
// handlers are registered here; main.js's state is read when a page asks.
const { compareWindows, fileWindows, changesWindows } = require('./app/git-windows').createGitWindows(ipcMain, () => ({
  createPageWindow, appPaths, bringForward, watchRepo: (dir: string) => gitGraphService.ensureRepoWatch(dir),
}), addSink);

// --- Any file in a window of its own (app/file-window.ts) ---
// Its sink and handler are added here; main.js's state is read when a page asks.
const { viewerFileWindows, openFileWindow } = require('./app/file-window').createFileWindow(ipcMain, addSink, () => ({ openedFiles, createPageWindow, path, appPaths }));

// --- Markdown files opened with Axiboard from the system (app/open-with.ts) ---
// Each one goes at the top of the Files tab's opened files and opens in a file
// window; the main window stays as it is. macOS hands a file over as an event,
// also before the app is ready (the files wait for ready); Windows and Linux on
// the command line, read at ready and in second-instance below.
const { createOpenWith, filesFromArgv } = require('./app/open-with') as typeof import('./app/open-with');
const openWith = createOpenWith(() => ({ openedFiles, readOpenedFilesState, saveOpenedFilesState, openFileWindow, emit, log }));
app.on('open-file', (event: Electron.Event, filePath: string) => {
  event.preventDefault();
  openWith.open([filePath]);
});
/** At ready, once the main window is made: the files that came before, and those of the first launch's command line. */
function openLaunchFiles() {
  openWith.ready();
  openWith.open(filesFromArgv(process.argv, { defaultApp: !!process.defaultApp, cwd: process.cwd() }));
}

// --- A pull request's page on GitHub in a window of its own (app/web-window.ts) ---
// Its handler is registered here; main.js's state is read when a page asks.
const { webWindows } = require('./app/web-window').createWebWindow(ipcMain, () => ({ webPage, bringForward, createPageWindow, appPaths }));

// --- The terminal's Commands palette in a window of its own (app/commands-window.ts) ---
// Its sink and handler are added here; main.js's state is read when a page asks.
const { commandsWindows } = require('./app/commands-window').createCommandsWindow(ipcMain, addSink, () => ({ bringForward, createPageWindow, appPaths }));

// The Improve prompt window in a window of its own (app/prompt-improver-window.ts),
// for the session it was opened for (prompt-improver-windows.js). Its handlers
// are registered here; main.js's state is read when it is used.
require('./app/prompt-improver-window').createPromptImproverWindow(ipcMain, { createPromptImproverWindows, bringForward }, () => ({
  createPageWindow, appPaths, sessionWindows, mainWindow,
}));

// --- The windows of their own open again at the next start (app/open-windows.ts) ---
// The list in the settings follows every window that opens or closes, until
// the app quits or the main window closes. main.js's state is read when they run.
const { rememberOpenWindows, freezeOpenWindows, restoreOpenWindows } = require('./app/open-windows').createOpenWindows(() => ({
  getSetting, setSetting, describeOpenWindows, windowsToRestore, toolWindows, projectWindows, log, TOOL_WINDOWS, PROJECT_WINDOW_TABS,
  dbModule, openProjectWindow, openToolWindow,
}));

// The pin of a window of its own: the kind of window a page runs in, and
// set-window-on-top (app/window-pin.ts). The collections are read when a page asks.
const windowPin = require('./app/window-pin').createWindowPin(() => ({
  toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows, commandsWindows, sessionWindows,
  BrowserWindow, saveToolWindowSettings,
}));

// --- IPC: windows (ipc/windows.ts) ---
// The tool and project windows, the always-on-top pin, and the session windows.
// main.js's state is read through these getters when a window asks; the pin's
// handler, windowPin.setWindowOnTop, when they are registered.
require('./ipc/windows').register(ipcMain, {
  get bringForward() { return bringForward; }, get BrowserWindow() { return BrowserWindow; }, get mainWindow() { return mainWindow; },
  get openProjectWindow() { return openProjectWindow; }, get openToolWindow() { return openToolWindow; },
  get PROJECT_WINDOW_RUN() { return PROJECT_WINDOW_RUN; }, get PROJECT_WINDOW_TABS() { return PROJECT_WINDOW_TABS; },
  get projectWindows() { return projectWindows; }, get rememberOpenWindows() { return rememberOpenWindows; },
  get sessionWindows() { return sessionWindows; }, get windowPin() { return windowPin; },
});

// The Task Manager window's actions on sessions and tasks (ipc/task-manager.ts).
require('./ipc/task-manager').register(ipcMain, () => ({ isProcessOwner, mainWindow, ownerRootPid, processMonitor, taskManager, ownedSession }));

function readSessionViewerEntries(row: Partial<SessionRow>) {
  // The harness owns its transcript naming and its on-disk format. Normalize
  // here so neither transcript consumer needs runtime-specific branches.
  const harness = getHarness(row.runtime);
  // A CLI keeping its sessions in a database reads them itself.
  if (harness.readEntriesSince) return harness.readEntriesSince(row, 0).entries;
  const jsonlPath = transcriptPath(row) as string;
  const content = fs.readFileSync(jsonlPath, 'utf-8');
  const entries: unknown[] = [];
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch {}
  }
  return harness.toViewerEntries(entries);
}

// --- Remote access: the mobile companion app ---
// Off until the sidebar switch turns it on (remote-server.js).

// A dev or test instance (its own data dir) gets its own default port, so it
// can run next to the installed app.
const REMOTE_DEFAULT_PORT = process.env.AXIBOARD_DATA_DIR ? 47210 : 47200;
const desktopName = os.hostname().replace(/\.local$/, '');

function remoteAccessSettings() {
  const stored = (getSetting('remoteAccess') || {}) as { enabled?: unknown; port?: number };
  return { enabled: !!stored.enabled, port: Number.isInteger(stored.port) ? stored.port as number : REMOTE_DEFAULT_PORT };
}

// --- Remote terminals and launches ---

const terminalFanout = createTerminalFanout();

// A live session by its id, and its PTY's size as a phone fits it and gives it
// back (app/terminal-io.ts). main.js's state is read when they run.
const { liveSession, resizeForRemote, releaseRemoteFit } = require('./app/terminal-io').createRemoteTerminals(() => ({ activeSessions, terminalFanout }));

// Unread and needs-you marks, and what phones have on screen.
const sessionNotices = createSessionNotices({ emit });
addSink(sessionNotices.eventSink);

// --- A session in a window of its own (session-windows.js) ---
// index.html?sessionWindow=<id>, opened from the main window, at its size.
// The window that shows a session gets its terminal output; a split in the
// window is started by the main window, which then moves the session to it.
// They close with the main window.
const sessionWindows = createSessionWindows({ createPageWindow, getMainWindow: () => mainWindow, activeSessions, sessionNotices, emit, bringForward, log });
addSink(sessionWindows.windowSink);

// A session that needs you, or finishes, while nobody looks at it: a system
// notification here, and one on each paired phone (session-alerts.js).
let frontSessionId: string | null = null; // the session in front in the main window
const isLookingAtSession = createLookingCheck({
  powerMonitor,
  // The sidebar's own window is part of the main one.
  focusedWindow: () => {
    const focused = BrowserWindow.getFocusedWindow();
    return sidebarWindow.isSidebarWindow(focused) ? mainWindow : focused;
  },
  mainWindow: () => mainWindow,
  frontSessionId: () => frontSessionId,
  sessionWindow: (sessionId: string) => sessionWindows.windowFor(sessionId),
});
const desktopNotifications = createDesktopNotifications({
  Notification,
  enabled: () => ((getSetting('global') || {}) as GlobalSettings).desktopNotifications !== false,
  open: openAlertSession,
  log,
});
const sessionAlerts = createSessionAlerts({
  emit,
  titleOf: alertTitle,
  isLooking: isLookingAtSession,
  onPhone: sessionNotices.viewedByPhone,
  show: desktopNotifications.show as Parameters<typeof createSessionAlerts>[0]['show'],
  close: desktopNotifications.close,
});
addSink(sessionAlerts.eventSink);
app.on('browser-window-focus', () => sessionAlerts.refresh());

/** The session's name as the lists show it, on one short line. */
function alertTitle(sessionId: string) {
  const row = getCachedSession(sessionId);
  const name = getMeta(sessionId)?.name || row?.aiTitle || row?.summary || liveSession(sessionId)?._cliTitle || '';
  return String(name).replace(/<\/?[a-zA-Z][^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** A notification was clicked: the window that shows the session comes forward. */
function openAlertSession(sessionId: string) {
  sessionAlerts.read(sessionId);
  const own = sessionWindows.windowFor(sessionId);
  if (own) {
    bringForward(own);
    return;
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  showWindow(mainWindow);
  if (process.platform === 'darwin') app.focus({ steal: true });
  mainWindow.webContents.send('open-session-alert', sessionId);
}

// A phone's change to a line of the plan, only if the line still holds the
// text the phone saw there (remote-plan.js), checked and made in one go on
// the plan in the database (projects.js changePlanLine).
function remotePlanEdit(channel: string) {
  return (_client: ClientHandle, projectId: string, kind: string, line: number, value: unknown, expected: unknown) =>
    projects.changePlanLine(projectId, kind, line, expected, channel === 'set-plan-item' ? { done: !!value } : { text: value });
}

// Files a phone may list, read and save: inside a project's folder or one attached to it.
// Claude's plans too, to read and save only: the chat opens the plan a session wrote.
const phoneRoots = () => [...dbModule.listProjects().map(p => p.root), ...dbModule.listAllProjectFolders().map(f => f.path)];
/**
 * A phone from before the Claude accounts looks for every plan in
 * ~/.claude/plans: one that is not there is looked for in the other accounts'.
 */
function planPathForPhone(filePath: string) {
  const name = /^~\/\.claude\/plans\/([^/\\]+\.md)$/.exec(filePath)?.[1];
  if (!name) return filePath;
  return claudePlanDirs().map(dir => path.join(dir, name)).find(file => fs.existsSync(file)) || filePath;
}
const phoneFiles = createPhoneFiles({ roots: phoneRoots, readRoots: claudePlanDirs, shell, uploadsDir: path.join(dbModule.DATA_DIR, 'uploads') });
// The sidebar's Files tab, for a phone: its files one by one (remote-listed-files.ts), the
// opened and pinned ones and the agent files main last answered a phone with.
let phoneMemoryPaths: string[] | null = null;
function phoneMemories(): MemoriesAnswer {
  const memories = getHandler('get-memories')!.fn(null) as MemoriesAnswer;
  phoneMemoryPaths = [...(memories.global?.files || []), ...(memories.projects || []).flatMap(project => project.files || [])].map(file => file.filePath);
  return memories;
}
/** The opened and pinned files of the Files tab. */
function phoneOpenedPaths(): string[] {
  const state = readOpenedFilesState();
  return [...state.opened.map(entry => entry.filePath), ...state.pinned];
}
const listedFiles = createListedFiles({
  listed: () => {
    const state = readOpenedFilesState();
    if (!phoneMemoryPaths) phoneMemories();
    return [...state.opened.map(entry => entry.filePath), ...state.pinned, ...(phoneMemoryPaths || [])];
  },
  pinnable: () => {
    if (!phoneMemoryPaths) phoneMemories();
    return [...readOpenedFilesState().opened.map(entry => entry.filePath), ...(phoneMemoryPaths || [])];
  },
});
const phoneTasks = createRemoteTasks({ roots: phoneRoots, taskManager });
const phoneAttachments = createAttachments({ dir: path.join(dbModule.DATA_DIR, 'attachments') });

// A phone's files, with the plan's three files answered from the database.
const phonePlanFiles = withPlanFiles({
  'read-project-file': (_client, projectPath, relativePath) => phoneFiles.read(projectPath, projects.phoneEnvFilePath(projectPath, relativePath)),
  'read-project-file-chunk': (_client, projectPath, relativePath, offset) => phoneFiles.chunk(projectPath, relativePath, offset),
  'save-project-file': (_client, projectPath, relativePath, content, expectedVersion) => phoneFiles.save(projectPath, projects.phoneEnvFilePath(projectPath, relativePath), content, expectedVersion),
  'locate-file': (_client, filePath, cwd) => phoneFiles.locate(planPathForPhone(filePath), cwd),
}, { projects, roots: phoneRoots });

// Remote methods that need to know which phone is calling, or are not IPC handlers.
const remoteLocalMethods = {
  'attach-terminal': (client: ClientHandle, sessionId: string, sinceSeq?: number | null) => {
    const session = liveSession(sessionId);
    if (!session) throw new Error('This session is not running');
    return terminalFanout.attach(session, sessionId, client, sinceSeq ?? null);
  },
  'detach-terminal': (client: ClientHandle, sessionId: string) => {
    const session = activeSessions.get(sessionId);
    if (session) {
      terminalFanout.detach(session, client);
      releaseRemoteFit(session, client);
    }
    return true;
  },
  // The desktop reflows too while a phone has the PTY at its size.
  'fit-terminal': (client: ClientHandle, sessionId: string, cols: number, rows: number) => {
    const session = liveSession(sessionId);
    if (!session) throw new Error('This session is not running');
    session.remoteFit = client;
    resizeForRemote(session, cols, rows);
    return { cols, rows };
  },
  'unfit-terminal': (client: ClientHandle, sessionId: string) => {
    const session = activeSessions.get(sessionId);
    const size = session ? releaseRemoteFit(session, client) : null;
    return size || (session?.pty ? { cols: session.pty.cols, rows: session.pty.rows } : null);
  },
  'get-session-notices': () => sessionNotices.snapshot(),
  'mark-read': (_client: ClientHandle, sessionId: string) => {
    sessionAlerts.read(sessionId);
    return sessionNotices.setRead(sessionId, true);
  },
  'mark-unread': (_client: ClientHandle, sessionId: string) => sessionNotices.setRead(sessionId, false),
  'set-viewing': (client: ClientHandle, sessionId: string | null | undefined) => {
    if (sessionId) sessionAlerts.read(sessionId);
    return sessionNotices.setViewing(client as unknown as string, sessionId || null);
  },
  'get-session-alerts': () => sessionAlerts.snapshot(),
  'list-pending-diffs': () => listPendingDiffs(),
  'run-schedule': (_client: ClientHandle, scheduleId: string) => sessionLauncher.runSchedule(scheduleId),
  'list-folders': (_client: ClientHandle, dir: string | null | undefined, hidden: unknown) => listFoldersForPhone(dir || undefined, { hidden: !!hidden }),
  'create-folder': (_client: ClientHandle, dir: unknown, name: unknown) => createFolder(dir, name),
  'list-project-directory': (_client: ClientHandle, projectPath: string, relativePath: string) => phoneFiles.list(projectPath, relativePath),
  // plan.md, plan-tracker.md and todos.md of a project whose plan is in the
  // database are read (and plan.md saved) there (remote-plan.js withPlanFiles).
  ...phonePlanFiles,
  'get-memories': () => phoneMemories(),
  // A phone pins only a file the lists already hold; unpinning is always allowed.
  // The Files tab's list for a phone: the files are touched off the main thread first (a macOS
  // prompt for Downloads or Documents waits there), and their text is not read again for the
  // search index, which only the computer's own tab refreshes (remote-listed-files.ts).
  'set-file-pinned': async (_client: ClientHandle, filePath: string, pinned: boolean) => {
    if (pinned && !listedFiles.canPin(filePath)) return { error: 'Only a file of the Files tab can be pinned' };
    await probeStats([...phoneOpenedPaths(), filePath]);
    return getHandler('set-file-pinned')!.fn(null, filePath, pinned);
  },
  'get-opened-files': async () => {
    await probeStats(phoneOpenedPaths());
    return describeOpenedFilesState(readOpenedFilesState());
  },
  // Dropping a file reindexes the others, which reads them.
  'remove-opened-file': async (_client: ClientHandle, filePath: string) => {
    await probeFiles(phoneOpenedPaths());
    return getHandler('remove-opened-file')!.fn(null, filePath);
  },
  'read-listed-file': (_client: ClientHandle, filePath: string) => listedFiles.read(filePath),
  'save-listed-file': (_client: ClientHandle, filePath: string, content: string, expectedVersion?: string) => listedFiles.save(filePath, content, expectedVersion),
  'manage-project-entry': (_client: ClientHandle, projectPath: string, relativePath: string, action: string, newName?: string) => phoneFiles.manage(projectPath, relativePath, action, newName),
  'trash-project-entries': (_client: ClientHandle, projectPath: string, relativePaths: string[]) => phoneFiles.trashMany(projectPath, relativePaths),
  'upload-project-file-chunk': (_client: ClientHandle, projectPath: string, folderRelative: string, name: string, piece: Parameters<typeof phoneFiles.upload>[3]) => phoneFiles.upload(projectPath, folderRelative, name, piece),
  'create-project-entry': (_client: ClientHandle, projectPath: string, folderRelative: string, name: string, kind: string) => phoneFiles.create(projectPath, folderRelative, name, kind),
  'duplicate-project-entry': (_client: ClientHandle, projectPath: string, relativePath: string) => phoneFiles.duplicate(projectPath, relativePath),
  'paste-project-entry': (_client: ClientHandle, sourcePath: string, sourceRelative: string, targetPath: string, targetRelative: string, mode: string) => phoneFiles.paste(sourcePath, sourceRelative, targetPath, targetRelative, mode),
  'get-file-timeline': (_client: ClientHandle, projectPath: string, relativePath: string) => phoneFiles.timeline(projectPath, relativePath),
  'get-file-timeline-diff': (_client: ClientHandle, projectPath: string, relativePath: string, hash: string | null | undefined, repoPath?: string, oldPath?: string) => phoneFiles.timelineDiff(projectPath, relativePath, hash, repoPath, oldPath),
  'search-project-files': (client: ClientHandle, root: string, options: Parameters<typeof phoneFiles.search>[1]) => phoneFiles.search(root, options, client),
  'replace-in-project-files': (_client: ClientHandle, root: string, options: Parameters<typeof phoneFiles.replace>[1]) => phoneFiles.replace(root, options),
  'add-project-file-bytes': (_client: ClientHandle, projectId: string, name: string, base64: string) => projects.addProjectFileBytes(projectId, name, Buffer.from(base64, 'base64')),
  'save-session-attachment': (_client: ClientHandle, sessionId: string, name: string, base64: string) => phoneAttachments.save(sessionId, name, Buffer.from(base64, 'base64')),
  ...phoneTasks.methods,
  'set-plan-item': remotePlanEdit('set-plan-item'),
  'edit-plan-item': remotePlanEdit('edit-plan-item'),
  'mcp-diff-response': (_client: ClientHandle, sessionId: string, diffId: string, action: string) => ({ ok: resolvePendingDiff(sessionId, diffId, action, null) }),
};

function remoteClientClosed(client: ClientHandle) {
  sessionNotices.clientClosed(client as unknown as string);
  terminalFanout.detachClient(client);
  for (const session of new Set(activeSessions.values())) releaseRemoteFit(session, client);
}

// Start, resume or fork a session with an id minted here, through the same
// open-terminal handler the window uses.
const sessionLauncher = createSessionLauncher({
  openTerminal: (...args: unknown[]) => getHandler('open-terminal')!.fn(null, ...args) as ReturnType<LauncherDeps['openTerminal']>,
  effectiveSettings,
  sessionConfig: require('../../shared/src/session-config'),
  getCachedSession: getCachedSession as LauncherDeps['getCachedSession'],
  activeSessions,
  onLaunched: () => notifyRendererProjectsChanged('sessions'),
  resolveScheduleLaunch: (id) => projects.resolveScheduleLaunch(id) as ReturnType<NonNullable<LauncherDeps['resolveScheduleLaunch']>>,
});

// --- Axiboard's tools for sessions (session-control.js) ---
// What a running session may do to others. Claude and Codex use them through a
// local MCP server (session-control-mcp.js), each session with its own token
// (session-control-tokens.js).

/** The sessions the Sessions tab shows in a project, its tracks' too. */
function projectSessionRows(projectId: string) {
  const node = projects.buildProjectTree(false).projects.find(project => project.id === projectId);
  return node ? [...node.sessions, ...node.tracks.flatMap(track => track.sessions)] : [];
}

/** Are there sessions, archived ones too, in a folder written exactly like this? Plain terminals are not sessions. */
function folderHasSessions(folder: string) {
  return buildProjectsFromCache(true)
    .some(entry => entry.projectPath === folder && entry.sessions.some(session => session.type !== 'terminal'));
}

/** A session's last messages. A read error is thrown: its text may show a path, so the core only logs it. */
async function readLastMessages(sessionId: string, count: number) {
  const row = getCachedSession(sessionId);
  if (!row) return { messages: [] }; // it has no transcript yet
  const harness = getHarness(row.runtime);
  return { messages: lastMessages(readViewerEntriesSince(harness as TranscriptHarness, row, 0).entries as Parameters<typeof lastMessages>[0], count, harness.id) };
}

/** A live session as session-states.js shows it, by its current id, or null. */
function liveStateOf(id: string) {
  return sessionStates(activeSessions).find(session => session.sessionId === id) || null;
}

/** Can a running session read its squad's messages: does it have Axiboard's tools now? */
function sessionHasTools(id: string) {
  const state = liveStateOf(id);
  if (!state || state.exited || state.type !== 'cli' || !effectiveSettings(state.projectPath).agentSessions) return false;
  // Claude's and Codex's token stops working when the session ends, or the server moves to another port.
  return state.runtime === 'opencode' ? opencodeTools.hasTools(id) : !!dbModule.getMeta(id)?.controlTokenHash;
}

/** What squad-delivery.js needs to know of a session, by its current id. */
function deliveryState(id: string) {
  const state = liveStateOf(id);
  if (!state || state.exited || state.type !== 'cli') return { live: false };
  return {
    live: true, busy: state.busy || state.subagents, attention: state.attention, exited: false,
    channel: state.runtime === 'opencode' ? 'api' : 'terminal',
  };
}

// Type into the terminal of a running session, by its current id (app/terminal-io.ts).
// main.js's state is read when a line is typed.
const { typeIntoSession } = require('./app/terminal-io').createTypeIntoSession(() => ({ activeSessions }));

// The squads' messages (squad-store.js) and the lines that wake a session to
// read them (squad-delivery.js): typed into Claude's and Codex's terminal,
// sent to OpenCode through its service (opencode-tools.js), never typed there.
const squadStore = createSquadStore({ dir: path.join(dbModule.DATA_DIR, 'squads') });
const squadDelivery = createSquadDelivery({
  stateOf: deliveryState,
  write: typeIntoSession,
  confirmIdle: async id => (await opencodeTools.state(id)) === 'idle',
  sendPrompt: (id, line, messageId) => opencodeTools.prompt(id, line, messageId as string),
  findPrompt: (id, messageId) => opencodeTools.findPrompt(id, messageId as string),
  newMessageId,
});

/**
 * Gives the folder a new Claude session starts in the answer Claude Code keeps
 * for its caller's folder about external CLAUDE.md imports (claude-trust.js),
 * so that it does not ask again there. Never throws.
 */
async function carryClaudeAnswers(from: string, to: string) {
  for (const file of claudeConfigFiles()) {
    const result = await claudeTrust.copyIncludesDecision(from, to, { file }) as { error?: string; keys: string[] };
    if (result.error) log.warn(`[trust] could not carry Claude Code's answer about CLAUDE.md imports: ${result.error}`);
    else if (result.keys.length) log.info(`[trust] Claude Code's answer about CLAUDE.md imports now also applies to ${result.keys.join(', ')}`);
  }
}

const sessionControl = createSessionControl({
  launcher: sessionLauncher as ControlDeps['launcher'],
  db: dbModule,
  projects: {
    listProjects: dbModule.listProjects,
    listProjectFolders: dbModule.listProjectFolders,
    listTracks: dbModule.listTracks,
    resolveScheduleContext: projects.resolveScheduleContext as ControlDeps['projects']['resolveScheduleContext'],
    isInside: projects.isInside,
    listProjectSessions: projectSessionRows as unknown as ControlDeps['projects']['listProjectSessions'],
    hasSessions: folderHasSessions,
  },
  liveStates: () => sessionStates(activeSessions) as ReturnType<ControlDeps['liveStates']>,
  liveState: liveStateOf as ControlDeps['liveState'],
  readTail: readLastMessages,
  stopSession: async id => getHandler('stop-session')!.fn(null, id) as Awaited<ReturnType<ControlDeps['stopSession']>>,
  // What OpenCode's service says a session does, for the waits, and the stop there of
  // one whose terminal has closed (opencode-tools.js).
  agentState: id => opencodeTools.state(id),
  stopEnded: (id, folder) => opencodeTools.stopEnded(id, folder),
  settingsFor: effectiveSettings,
  isCliEnabled: cli => !disabledHarnessIds().has(cli),
  newId: () => require('crypto').randomUUID(),
  log,
  squads: squadStore,
  wake: (id, line) => squadDelivery.enqueue(id, line),
  hasTools: sessionHasTools,
  emit,
  createWorktree: (projectId, spec) => createProjectWorktree(projectId, spec) as ReturnType<ControlDeps['createWorktree']>,
  carryClaudeAnswers,
  // read_plan and update_plan: the projects' plans in the database (plan-store.ts).
  plans: projects.planTools(),
});
addSink((channel, args) => sessionControl.onLiveEvent(channel, args));

// What may change whether a session can take a wake line now, and its new ids.
const DELIVERY_EVENTS = new Set(['cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'process-exited']);
addSink((channel, [id, newId] = []) => {
  if (channel === 'session-detected' || channel === 'session-forked') {
    squadDelivery.rekey(id as string, newId as string);
    squadDelivery.onStateChange(newId as string);
  } else if (DELIVERY_EVENTS.has(channel)) {
    squadDelivery.onStateChange(id as string);
  }
});

const sessionControlTokens = createControlTokens({ db: dbModule });
const sessionControlServer = createMcpHttpServer({
  control: sessionControl, tokens: sessionControlTokens, log, appVersion: app.getVersion(),
});

// OpenCode gets them from the app instead, on a connection to its shared
// service, where its sessions are known by their ids (opencode-tools.js).
// rekey is also handed a 'session-detected' event's arguments as they come (old id, new id).
const opencodeTools: ReturnType<typeof createOpencodeTools> & { rekey(...args: unknown[]): void } = createOpencodeTools({
  dataDir: dbModule.DATA_DIR,
  home: os.homedir(),
  harness: () => getHarness('opencode') as Harness & ReturnType<Parameters<typeof createOpencodeTools>[0]['harness']>,
  handleRpc: createRpcHandler({ control: sessionControl, log, appVersion: app.getVersion() }),
  checkCaller: id => sessionControl.checkCaller(id),
  settingsFor: folder => effectiveSettings(folder),
  sessions: activeSessions,
  emit,
  texts: { has: id => !!getMeta(id)?.opencodeText, set: (id, written) => dbModule.setOpencodeText(id, written) },
  log,
});
addSink((channel, args) => {
  if (channel === 'session-detected') opencodeTools.rekey(...args);
});
// Over once the server has started, or cannot (its url() is then ''). Never rejects.
let sessionControlReady = Promise.resolve();
let sessionControlStopped = false; // for good, when the app quits

// The sessions herdr-core keeps running know only the port they started with.
const CONTROL_PORT_KEY = 'agentSessions:port';

function savedControlPort() {
  const port = getSetting(CONTROL_PORT_KEY) as number;
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/** Start the server, on the same port as last time if it is free, once the sessions herdr-core kept are known. */
async function startSessionControl() {
  try {
    await sessionsReady;
    if (sessionControlStopped) return;
    removeEndedMcpFiles();
    opencodeTools.removeOldLaunches();
    const savedPort = savedControlPort();
    const port = await sessionControlServer.start(savedPort ?? 0);
    if (!sessionControlStopped) {
      keepControlPort(port, savedPort);
      return;
    }
  } catch (err) {
    if (!sessionControlStopped) log.error('[session-control] the MCP server could not start', err);
  }
  // It may be open: the app is quitting, or its port could not be kept. It stops
  // listening at once, and sessionControlReady must not wait for its connections.
  sessionControlServer.stop();
}

/**
 * Sessions that are still running go on sending their tokens to the old port,
 * where another program may listen now: none of those tokens may work on the
 * new one. This runs before any request, because nothing else can run between
 * the start of the server and this. If any of it fails, the server must stop:
 * the old tokens would work, or the next start would not know of this port.
 */
function keepControlPort(port: number, savedPort: number | null) {
  if (port === savedPort) return;
  if (savedPort !== null) dbModule.clearControlTokenHashes();
  setSetting(CONTROL_PORT_KEY, port);
}

/** For the quit, which does not wait for it. Nothing starts the server again, not even a start in progress. */
function stopSessionControl() {
  sessionControlStopped = true;
  sessionControlServer.stop();
  opencodeTools.close();
}

/** Where the sessions' own MCP configs are (session-mcp-config.js). */
function sessionMcpDir() {
  return path.join(app.getPath('userData'), 'session-mcp');
}

// The ids of what herdr-core may have been running when the app started
// (recordedIds), or null when they are not all known.
let keptSessionIds: string[] | null = null;

/**
 * Remove the files of sessions that ended while the app was closed. Only at the
 * start, before the server runs: a launch that makes a file waits for that
 * (sessionControlReady), so there can be no new file here. Without every id
 * from herdr-core, nothing says which processes still use theirs: all stay.
 */
function removeEndedMcpFiles() {
  if (!keptSessionIds) return;
  const open = [...activeSessions].flatMap(([id, session]) => [id, session.realSessionId, session.tools?.launchId]);
  try {
    removeSessionMcpFiles(sessionMcpDir(), [...keptSessionIds, ...open] as string[]);
  } catch (err) {
    log.error('[session-control] could not remove the files of ended sessions', err);
  }
}

// OpenCode does not get its tools when it starts.
const CLIS_WITH_TOOLS = new Set(['claude', 'codex']);

/**
 * Give a session that is about to start Axiboard's tools. Returns null when
 * it starts without them, or
 *   options, env  for its CLI (session-mcp-config.js); Codex's token is in `env`
 *   token         only to keep it out of an error
 *   tools         what endTools needs when the session ends, or does not start:
 *                 { launchId, tokenHash }. Claude's file has the launch's id,
 *                 and the token is known by its hash, so that neither depends
 *                 on the session's id, which may change. Codex has no file
 *
 * Nothing here may keep a session from starting. After an error, what was made
 * is undone, and it starts without the tools.
 */
function giveTools(sessionId: string, { harnessId, projectPath, graph }: { harnessId: string; projectPath: string; graph?: McpGraphArg }) {
  if (!CLIS_WITH_TOOLS.has(harnessId)) return null;
  let isIssued = false;
  let token: string | null = null;
  try {
    const url = effectiveSettings(projectPath).agentSessions ? sessionControlServer.url() : '';
    if (!url) return null;
    const proxyBypass = harnessId === 'claude' ? new URL(url).host : '127.0.0.1';
    isIssued = true; // even if it fails: it may have replaced the old one
    token = sessionControlTokens.issue(sessionId);
    const { controlTokenHash: tokenHash } = getMeta(sessionId) as SessionMetaRow;
    const dir = sessionMcpDir();
    const launchId = harnessId === 'claude' ? newLaunchId(dir, sessionId) : null;
    // The file comes last: nothing after it can fail.
    const { env, ...options } = sessionMcpOptions({ harnessId, url, token, graph, dir, sessionId: launchId as string });
    return { options, env, token, proxyBypass, tools: { launchId, tokenHash } };
  } catch (err) {
    log.error(`[session-control] ${sessionId} starts without Axiboard's tools: ${withoutToken((err as Error).message, token)}`);
  }
  try {
    if (isIssued) dbModule.setControlTokenHash(sessionId, null);
  } catch (err) {
    log.error(`[session-control] could not undo the token of ${sessionId}`, err);
  }
  return null;
}

/**
 * The end of what giveTools made: the token stops working and the file is
 * removed. They are only this process's, also when the same session has been
 * started again. Never throws. While the app quits, the database may already be
 * closed: what is left there is of no use to anybody.
 */
function endTools(tools: SessionTools | null | undefined) {
  if (!tools) return;
  const steps = [
    () => dbModule.clearControlTokenHash(tools.tokenHash),
    () => { if (tools.launchId) removeLaunchFiles(sessionMcpDir(), tools.launchId); },
  ];
  for (const step of steps) {
    try { step(); } catch (err) {
      if (!appIsQuitting) log.error("[session-control] could not remove a session's token or file", err);
    }
  }
}

// What the closing of the last window stopped, until its exit comes. These
// sessions have left activeSessions, and the app may quit before their exits.
const stoppedSessions = new Set<MainSession>();

/**
 * End a session's tools, at its exit or at the quit, whichever comes first. Only
 * once: after that, another process may have a file with the same name.
 */
function endSessionTools(session: MainSession) {
  stoppedSessions.delete(session);
  const { tools } = session;
  session.tools = null;
  endTools(tools);
  if (session.opencode) opencodeTools.exited(session);
}

const remoteAuth = createRemoteAuth({ nacl, getSetting, setSetting });
const remoteServer = createRemoteServer({
  protocol: createRemoteProtocol(nacl),
  auth: remoteAuth,
  api: createRemoteApi({ getHandler, localMethods: remoteLocalMethods }),
  log,
  appVersion: app.getVersion(),
  desktopName,
  // From the Internet a phone comes through a tunnel, with the access key.
  accessKey: () => remoteAuth.accessKey(),
  routes: () => remoteTunnels.routes(),
  onStatus: (status) => emit('remote-access-status', remoteAccessStatus(status)),
  onClientClosed: remoteClientClosed,
});
addSink(remoteServer.eventSink);

// Cloudflare and ngrok, for the Fork: they run while remote access is on.
const remoteTunnels = createRemoteTunnels({
  getSetting,
  setSetting,
  encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
  decrypt: (text) => safeStorage.decryptString(Buffer.from(text, 'base64')),
  spawn: require('child_process').spawn,
  fetch: (...args: Parameters<typeof fetch>) => fetch(...args),
  log,
  port: () => remoteAccessSettings().port,
  configDir: path.join(app.getPath('userData'), 'tunnels'),
  onChange: () => emit('remote-access-status', remoteAccessStatus()),
});

// While remote access is on, a working session keeps the Mac from idle sleep.
const powerSaveGuard = createPowerSaveGuard({
  powerSaveBlocker,
  wanted: () => remoteServer.status().running && [...activeSessions.values()].some(s => !s.exited && s._cliBusy),
});
addSink((channel) => {
  if (channel === 'cli-busy-state' || channel === 'process-exited' || channel === 'remote-access-status') powerSaveGuard.update();
});

function remoteAccessStatus(status = remoteServer.status()) {
  const { enabled, port } = remoteAccessSettings();
  return { enabled, port, paired: remoteAuth.listDevices().length, running: status.running, error: status.error, clients: status.clients || [], tunnels: remoteTunnels.status() };
}

// A port held by another program, or by another copy of the app,
// frees up when that one quits. While access is switched on, keep trying,
// so paired phones get back in without anyone touching the switch.
const REMOTE_RETRY_MS = 5000;
let remoteRetryTimer: ReturnType<typeof setTimeout> | null = null;

async function startRemoteAccess() {
  clearTimeout(remoteRetryTimer as NodeJS.Timeout);
  remoteRetryTimer = null;
  const started = await remoteServer.start(remoteAccessSettings().port);
  if (started.running) {
    remoteTunnels.start();
  } else if (remoteAccessSettings().enabled && /already in use/.test(started.error || '')) {
    remoteRetryTimer = setTimeout(() => {
      if (remoteAccessSettings().enabled && !remoteServer.status().running) startRemoteAccess();
    }, REMOTE_RETRY_MS);
    remoteRetryTimer.unref?.();
  }
  return started;
}

async function setRemoteAccessEnabled(enabled: boolean) {
  setSetting('remoteAccess', { ...remoteAccessSettings(), enabled });
  if (enabled) {
    await startRemoteAccess();
  } else {
    clearTimeout(remoteRetryTimer as NodeJS.Timeout);
    remoteRetryTimer = null;
    remoteAuth.cancelPairing();
    remoteTunnels.stop();
    await remoteServer.stop();
  }
  return remoteAccessStatus();
}

// Remote access's handlers (ipc/remote.ts).
require('./ipc/remote').register(ipcMain, () => ({
  remoteAccessStatus, setRemoteAccessEnabled, remoteAccessSettings, setSetting, remoteServer, remoteTunnels, remoteAuth,
  reachableAddresses, os, pairingLink, desktopName, qrcode, emit,
}));

// --- IPC: open-terminal ---
// Follow a session's PTY (app/wire-session-pty.ts): busy/idle and notifications
// from its OSC output, the replay buffer, the window, and its exit. For a
// session started here and for one herdr-core kept running alike. main.js's
// state is read on each chunk, at the exit, and when an id is checked.
const sessionPtyWiring = require('./app/wire-session-pty').createWireSessionPty({
  data: () => ({
    sendTerminalBusy, takeStatusRecords, isOwnStatusReport, applyStatusReport, log, emit, getCachedSession,
    notifyRendererProjectsChanged, markBusy, markIdle, progressBusyState, MAX_BUFFER_SIZE, terminalFanout,
  }),
  exit: () => ({ endSessionTools, closeMcpServer, detachMcpServer, appIsQuitting, activeSessions, emit, knowledge }),
  sessions: () => activeSessions,
});
// ── The IDE bridge (mcp-bridge.ts, ide-bridge-server.ts) ──
// A process of its own, which holds the sessions' IDE servers, so Claude stays
// connected while Axiboard restarts. It runs the app's own Node
// (ELECTRON_RUN_AS_NODE), as the hooks do, detached, and ends by itself.

/** The first port of the IDE servers (Settings › IDE Port). */
function ideBasePort(): number {
  const port = (getSetting('global') as GlobalSettings | null)?.ideBasePort;
  return Number.isInteger(port) && (port as number) >= 1024 && (port as number) <= 65535 ? port as number : DEFAULT_IDE_BASE_PORT;
}

function spawnIdeBridge(): void {
  const { spawn } = require('child_process') as typeof import('child_process');
  const args = [
    appPaths.ideBridgeScript(),
    '--data-dir', dbModule.DATA_DIR,
    '--ide-dir', path.join(os.homedir(), '.claude', 'ide'),
    '--version', app.getVersion(),
  ];
  try {
    const child = spawn(process.execPath, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    child.on('error', (err) => log.error('[ide-bridge] could not start the bridge', err));
    child.unref();
  } catch (err) {
    log.error('[ide-bridge] could not start the bridge', err);
  }
}

function startIdeBridge(): void {
  initIdeBridge({
    dataDir: dbModule.DATA_DIR,
    version: app.getVersion(),
    spawnBridge: spawnIdeBridge,
    log: { debug: (m) => log.debug(m), info: (m) => log.info(m), warn: (m) => log.warn(m), error: (m, err) => log.error(m, err) },
    basePort: ideBasePort,
  }).catch((err) => log.error('[ide-bridge] could not connect', err));
}

/** A session that goes on running when Axiboard quits (in herdr-core), by its id now or at its launch. */
function isKeptRunning(sessionId: string): boolean {
  for (const [id, session] of activeSessions) {
    if (id !== sessionId && (session as { realSessionId?: string }).realSessionId !== sessionId) continue;
    return !session.exited && !!(session.pty as { detach?: unknown } | null)?.detach;
  }
  return false;
}

function wireSessionPty(sessionId: string, session: MainSession, harness: Harness | null) {
  sessionPtyWiring.wireSessionPty(sessionId, session, harness);
}

// A session's PTY, in herdr-core or node-pty (app/open-terminal.ts). main.js's
// state is read when a session starts.
const sessionPtySpawner = require('./app/open-terminal').createSpawnSessionPty(() => ({ hcEngine, pty }));
/** A session's PTY: in herdr-core when it runs, else node-pty. `labels` let a later start find it. */
function spawnSessionPty(file: SpawnPtyArgs[0], args: SpawnPtyArgs[1], options: SpawnPtyArgs[2], labels: SpawnPtyArgs[3], privateToken?: SpawnPtyArgs[4]) {
  return sessionPtySpawner.spawnSessionPty(file, args, options, labels, privateToken);
}

/**
 * Start herdr-core unless it is turned off or missing, then pick up the
 * sessions it kept running while Axiboard was closed. Axiboard has its
 * own hc session (per data dir), started with the clean PTY environment:
 * the core keeps the environment of whoever starts it.
 */
async function startTerminalEngine() {
  const wanted = ((getSetting('global') || {}) as GlobalSettings).terminalEngine !== 'inside';
  if (!wanted) { terminalEngineStatus = { engine: 'inside', reason: 'Turned off in settings' }; return; }
  const found = locateHc({ userDataDir: app.getPath('userData') });
  if (!found) {
    terminalEngineStatus = { engine: 'inside', reason: 'herdr-core is not installed' };
    log.info('[hc] herdr-core not found; sessions run inside Axiboard');
    return;
  }
  const hcSession = hcSessionName(process.env.AXIBOARD_DATA_DIR);
  try {
    hcEngine = await createHcEngine({ binary: found.path, env: { ...cleanPtyEnv, HC_SESSION: hcSession }, log });
    terminalEngineStatus = { engine: 'hc', version: found.version, source: found.source, path: found.path, session: hcSession };
    log.info(`[hc] sessions run in herdr-core ${found.version} (${found.source}, session ${hcSession})`);
  } catch (err) {
    hcEngine = null;
    terminalEngineStatus = { engine: 'inside', reason: `herdr-core could not start: ${(err as Error).message}` };
    log.error('[hc] could not start herdr-core; sessions run inside Axiboard', err);
    return;
  }
  try {
    await adoptHcSessions();
    keptSessionIds = recordedIds(hcEngine.mayBeRunning());
  } catch (err) {
    log.error('[hc] could not list kept sessions', err);
  }
}

// The sessions herdr-core kept running (app/hc-adopt.ts): each is rebuilt from
// its labels and attached again, and Claude's ids are claimed as soon as they
// are known. main.js's state is read when they run.
const hcAdopt = require('./app/hc-adopt').createHcAdopt(() => ({
  path, fs, process, PROJECTS_DIR, DEFAULT_HARNESS, readHead, encodeProjectPath, getHarness, getMeta, getCachedSession,
  createTerminalActivity, startTerminalActivitySweep, activeSessions, claimSessionId, wireSessionPty,
  opencodeTools, knowledge, log, hcEngine, adoptMcpServer, accountWatch,
}));
const { claimKnownClaudeId, recordedIds, adoptHcSessions } = hcAdopt;

// The startup files through which a terminal sources its environment files,
// written into the data folder once per run (shell-env.js).
let shellEnvWrappers: ReturnType<typeof shellEnv.ensureWrappers> | null = null;
function shellEnvWrapperDir() {
  if (!shellEnvWrappers) shellEnvWrappers = shellEnv.ensureWrappers(path.join(dbModule.DATA_DIR, 'shell-env'));
  return shellEnvWrappers;
}

/** The shell profile a session in `projectPath` starts with: the project's, the global one, the default. */
function effectiveShellProfileId(projectPath: string | null | undefined) {
  const global = (getSetting('global') || {}) as GlobalSettings;
  const project = (projectPath ? (getSetting('project:' + projectPath) || {}) : {}) as ProjectSettings;
  let profileId = SETTING_DEFAULTS.shellProfile;
  if (global.shellProfile !== undefined && global.shellProfile !== null) profileId = global.shellProfile;
  if (project.shellProfile !== undefined && project.shellProfile !== null) profileId = project.shellProfile;
  return profileId;
}

// The helpers open-terminal uses for a session's launch (app/open-terminal-launch.ts).
// main.js's state is read when they run.
const launchHelpers = require('./app/open-terminal-launch').createLaunchHelpers(() => ({ getMeta, projects, log, hcEngine, activeSessions, sessionWindows }));
const { withoutWindowLaunch, withForkProject, recordLaunchLink, endFailedStart, reattachSession } = launchHelpers;
function launchedSessionError(sessionOptions: LaunchErrorOptions) {
  return launchHelpers.launchedSessionError(sessionOptions);
}

// The command guard's rules, for the Claude sessions another one asked for (app/open-terminal-launch.ts).
const { launchedSessionSettings, guardRulesChanged } = require('./app/open-terminal-launch').createGuardRules(() => ({
  path, sessionMcpDir, effectiveSettings, launchedClaudeSettings, writeGuardRules, guardHooks, followGuardRules, log,
}));

// A session's launch, from a window, a phone, a schedule or another session
// (app/open-terminal.ts). main.js's state is read when a launch begins, and its
// lets again where a launch reads them after a wait.
require('./app/open-terminal').register(ipcMain, () => ({
  withoutWindowLaunch, mainWindow, sessionsReady, sessionControlReady, shouldBlockArchivedSession, getMeta, activeSessions,
  reattachSession, fs, getCachedSession, shouldStartFresh, log, withForkProject, projects, DEFAULT_HARNESS, getHarness,
  BrowserWindow, confirmFolderTrust, effectiveShellProfileId, resolveShell, isWslShell, windowsToWslPath, path,
  encodeProjectPath, PROJECTS_DIR, readHead, endTools, closeMcpServer, opencodeTools, findOpenSession, cleanPtyEnv,
  shellArgs, shellEnv, shellEnvWrapperDir, spawnSessionPty, os, knowledge, CLIS_WITH_TOOLS, startMcpServer,
  launchedSessionError, giveTools, launchedSessionSettings, quoteArgvForShell, envSourcePrefix, loopbackProxyPrefix,
  isTokenVar, bypassLoopbackProxy, withoutToken, createTerminalActivity, process, claimKnownClaudeId, sessionWindows,
  startTerminalActivitySweep, wireSessionPty, endFailedStart, recordLaunchLink,
  accounts: claudeAccounts, accountWatch, claudeAccountPrefix, claudeConversationPrefix,
}));

// "Squad messages" in a session's menu: its squad's story.md, written now (ipc/squads.ts).
require('./ipc/squads').register(ipcMain, () => ({ sessionControl }));

// An interface an agent showed with show_ui, by its id (ipc/genui.ts, genui-store.ts).
require('./ipc/genui').register(ipcMain, { get: require('./genui-store').get, prune: require('./genui-store').prune });

// "New squad…" in a project's menu (src/renderer/views/schedules/squad-dialog.tsx): a ready-made squad's sessions (squad-launch.js, app/squad-start.ts).
require('./app/squad-start').register(ipcMain, () => ({ startSquad, sessionLauncher, projects, effectiveSettings, dbModule, log }));

// --- IPC: terminal-resize (fire-and-forget) and close-terminal (app/terminal-size.ts) ---
require('./app/terminal-size').register(ipcMain, () => ({ activeSessions, sessionWindows, terminalFanout, setTimeout }));

// --- Plain-terminal activity: working, or waiting at the prompt? ---

/** One place to tell the renderer a terminal started or stopped working. */
function sendTerminalBusy(session: MainSession, sessionId: string, busy: boolean) {
  session._cliBusy = busy;
  log.debug(`[terminal-activity] session=${sessionId} → ${busy ? 'BUSY' : 'IDLE'} ${JSON.stringify(session.activity!.state())}`);
  emit('cli-busy-state', sessionId, busy);
}

// One sweep for every tracked terminal rather than a timer each. Reading
// `pty.process` costs ~18us, and only a shell that sends no prompt marks is
// read at all, so 50 terminals stay well under a millisecond per sweep.
const TERMINAL_ACTIVITY_INTERVAL_MS = 500;
let terminalActivityTimer: ReturnType<typeof setInterval> | null = null;

function sweepTerminalActivity() {
  let tracked = 0;
  for (const [sessionId, session] of activeSessions) {
    if (!session.activity || session.exited) continue;
    tracked++;
    let busy: boolean | null = null;
    if (session.activity.needsPoll()) {
      // A PTY that has just exited throws here rather than returning a name.
      let name: string | null = null;
      try { name = session.pty.process as string; } catch {}
      busy = session.activity.feedProcess(name);
    }
    // Ticked either way: a silent command crosses the busy threshold with no
    // output to settle on.
    if (busy === null) busy = session.activity.tick();
    if (busy !== null) sendTerminalBusy(session, sessionId, busy);
  }
  if (tracked === 0) {
    clearInterval(terminalActivityTimer as NodeJS.Timeout);
    terminalActivityTimer = null;
  }
}

/** Started when the first terminal appears, stopped when the last one goes. */
function startTerminalActivitySweep() {
  if (terminalActivityTimer) return;
  terminalActivityTimer = setInterval(sweepTerminalActivity, TERMINAL_ACTIVITY_INTERVAL_MS);
  terminalActivityTimer.unref?.();
}

// --- Subagents at work while the main agent waits (subagent-activity.js) ---
// The CLI is idle while its agent waits for a subagent, so busy alone shows
// nothing. Every few seconds, each live Claude session's subagents are read;
// a change goes out as cli-subagent-state, to the window and to the phones.
const SUBAGENT_SWEEP_MS = 3000;

function sweepSubagents() {
  const seen = new Set();
  for (const [key, session] of activeSessions) {
    if (seen.has(session)) continue;
    seen.add(session);
    const sessionId = session.realSessionId || key;
    let running = false;
    // Only Claude keeps its subagents' transcripts in a folder beside the session's.
    if (!session.exited && !session.isPlainTerminal && (session.runtime || DEFAULT_HARNESS) === DEFAULT_HARNESS) {
      const row = getCachedSession(sessionId);
      if (row) {
        try { running = subagentsRunning(subagentsDirFor(transcriptPath(row as Partial<SessionRow>))); } catch { running = false; }
      }
    }
    if (running !== !!session._subagentsBusy) {
      session._subagentsBusy = running;
      log.debug(`[subagents] session=${sessionId} → ${running ? 'WORKING' : 'DONE'}`);
      emit('cli-subagent-state', sessionId, running);
    }
  }
}

const subagentSweepTimer = setInterval(sweepSubagents, SUBAGENT_SWEEP_MS);
subagentSweepTimer.unref?.();

// Session transitions → session-transitions.js
const sessionTransitions = require('./session-transitions') as typeof import('./session-transitions');
sessionTransitions.init({ PROJECTS_DIR, activeSessions, log, rekeyMcpServer, copySessionAssignment, rekeySessionLaunch });
const { detectSessionTransitions, claimSessionId, isSessionIdClaimed } = sessionTransitions;

// --- fs.watch on projects directory ---
let projectsWatchers: import('fs').FSWatcher[] = [];

// Claude's projects folders, one for each account, watched
// (app/projects-watcher.ts). main.js's state is read when it starts, on each
// event and when the changes are flushed, and each watcher is handed back.
const projectsWatching = require('./app/projects-watcher').createProjectsWatcher(() => ({
  fs, path, PROJECTS_DIR, DEFAULT_HARNESS, harnessEnabled, claudeHarness, hasPendingLaunches, resolvePendingLaunches,
  detectSessionTransitions, refreshFolder, notifyRendererProjectsChanged, setTimeout, clearTimeout, console,
  claudeRoots: () => claudeAccounts.projectsRoots().map(({ root }) => root),
  setProjectsWatcher: (watcher: import('fs').FSWatcher) => { projectsWatchers.push(watcher); },
}));
function startProjectsWatcher() {
  projectsWatching.startProjectsWatcher();
}
function stopProjectsWatcher() {
  for (const watcher of projectsWatchers) { try { watcher.close(); } catch {} }
  projectsWatchers = [];
}
function restartProjectsWatcher() {
  stopProjectsWatcher();
  startProjectsWatcher();
}

// Pending launches (app/pending-launch.ts): a session started under a temporary
// id gets its real one when its transcript turns up. main.js's state is read when they run.
const pendingLaunch = require('./app/pending-launch').createPendingLaunch(() => ({
  activeSessions, getHarness, DEFAULT_HARNESS, PROJECTS_DIR, fs, path, log, emit, dbModule,
  claimSessionId, isSessionIdClaimed, rekeyMcpServer, moveSessionAssignment, rekeyPlanLinks,
}));
const { resolvePendingLaunches, sweepPendingLaunches, pendingLaunchTags, hasPendingLaunches } = pendingLaunch;

// --- fs.watch on each non-Claude harness's sessions directory ---
//
// Separate from startProjectsWatcher because the path shape is different: a
// Claude event names <project-folder>/<file>, a codex event names
// <YYYY>/<MM>/<DD>/<file>. Both end up calling refreshFolder with a folder key.
// The watchers (app/harness-watchers.ts) read main.js's state when they start,
// on each event and when a pass runs.
const { stopHarnessWatchers, startHarnessWatchers } = require('./app/harness-watchers').createHarnessWatchers(() => ({
  fs, path, availableHarnesses, harnessEnabled, getHarnessForFolder, hasPendingLaunches, resolvePendingLaunches,
  pendingLaunchTags, sessionCache, refreshFolder, refreshHarnessTitles, notifyRendererProjectsChanged, opencodeTools, log,
  setTimeout, clearTimeout,
}));

// --- IPC: the licences of the app and of what it ships, by the id of a document ---
const licenseDocuments = createLicenseDocuments({
  packaged: app.isPackaged,
  platform: process.platform, arch: process.arch,
  resourcesPath: process.resourcesPath,
  execDir: path.dirname(process.execPath),
  appDir: appPaths.appRoot,
  openPath: file => shell.openPath(file),
});

// On macOS quitAndInstall closes the window before before-quit, and a closed
// window may only hide: mark the quit once Squirrel really starts it.
if (process.platform === 'darwin') {
  require('electron').autoUpdater.on('before-quit-for-update', () => { appIsQuitting = true; });
}

// --- App lifecycle ---
// Prevent a second Electron instance from killing active PTY sessions.
// This happens when the user replaces the AppImage while Axiboard is running:
// the OS spawns the new binary, which would otherwise initialise a second process
// and leave the first one's node-pty sessions orphaned or killed.
// requestSingleInstanceLock ensures only one instance runs at a time. The second
// launch quits immediately; the first brings its window to the front.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  // A second launch: the files it names open here (Open with on Windows and
  // Linux); without any, the existing window comes to the front.
  app.on('second-instance', (_event: Electron.Event, argv: string[], workingDirectory: string) => {
    const files = filesFromArgv(argv, { defaultApp: !!process.defaultApp, cwd: workingDirectory });
    if (files.length) openWith.open(files);
    else if (mainWindow) showWindow(mainWindow);
  });


// --- Scheduled task ticker ---
// Main owns the clock: a renderer timer is throttled while the window is
// hidden, and a schedule has to fire at the minute it names. Each fire is one
// 'schedule-due' event; the renderer launches the session, because the
// terminal lives there. A schedule whose last session is still working is
// skipped by projects.dueSchedules.
let scheduleTickerStop: (() => void) | null = null;
// "Still working" is the CLI being busy, not the PTY being open: an
// interactive session sits at its prompt until someone closes it, and that
// must not stop the next run.
function isSessionBusy(sessionId: string) {
  const session = activeSessions.get(sessionId);
  return !!session && !session.exited && !!session._cliBusy;
}
function fireSchedules(ids: string[], reason: string) {
  if (!ids.length || !mainWindow || mainWindow.isDestroyed()) return;
  for (const id of ids) {
    const launch = projects.resolveScheduleLaunch(id);
    if (launch.error) { log.warn(`[schedule] ${id}: ${launch.error}`); continue; }
    log.info(`[schedule] ${reason}: ${(launch as { schedule: { name: string } }).schedule.name}`);
    emit('schedule-due', launch);
  }
}
function startScheduleTicker() {
  if (scheduleTickerStop) return;
  let interval: ReturnType<typeof setInterval> | null = null;
  const tick = () => {
    try { fireSchedules(projects.dueSchedules(new Date(), isSessionBusy), 'due'); } catch (err) {
      log.error('[schedule] tick failed', err);
    }
  };
  // Align to the minute so a 9:00 schedule fires at 9:00:00, not 9:00:37.
  const first = setTimeout(() => { tick(); interval = setInterval(tick, 60 * 1000); }, (60 - new Date().getSeconds()) * 1000);
  // Catch-up runs, for schedules that asked for it, once the renderer has had
  // time to load. Missed while the app was closed means missed since the last
  // run (projects.missedSchedules).
  const catchUp = setTimeout(() => {
    try { fireSchedules(projects.missedSchedules(new Date(), isSessionBusy), 'catch-up'); } catch (err) {
      log.error('[schedule] catch-up failed', err);
    }
  }, 20 * 1000);
  scheduleTickerStop = () => { clearTimeout(first); clearTimeout(catchUp); if (interval) clearInterval(interval); scheduleTickerStop = null; };
}

  app.whenReady().then(() => {
    protocol.handle(PREVIEW_SCHEME, handlePreviewAssetRequest);
    // A Terminal Theme chosen before the Theme setting covered the terminals becomes the Theme, once (app/start-theme.ts).
    require('./app/start-theme').applyStartTheme({ SettingsModel, getSetting, setSetting, windowTheme });
    webPage.setupWebPages({ app: app as typeof app & Parameters<typeof webPage.setupWebPages>[0]['app'], session: electronSession, shell, clipboard, Menu, log });
    buildMenu();
    initializeHiddenProjectTimestamps();
    // The IDE bridge first: it may have servers of kept sessions, and diffs that wait for them.
    startIdeBridge();
    sessionsReady = startTerminalEngine();
    // Once the kept sessions are picked up, the bridge's servers of sessions that ended go.
    // (An engine that does not start says so where it starts.)
    void sessionsReady.then(
      () => reconcileMcpServers().catch((err) => log.error('[ide-bridge] could not reconcile', err)),
      () => {},
    );
    sessionControlReady = startSessionControl();
    createWindow();
    // The files the system opened Axiboard with, in front of the main window.
    openLaunchFiles();
    startProjectsWatcher();
    startHarnessWatchers();
    // Retry legacy imports each launch; successful files are remembered in
    // the DB, including deleted tasks. Missing folders can be picked up later.
    // Then tick once a minute and launch due tasks through the renderer.
    try {
      const imported = projects.importLegacySchedules(scanSchedules(log) as Parameters<typeof projects.importLegacySchedules>[0]);
      if (imported) log.info(`[schedule] Imported ${imported} schedule file(s) as folder schedules`);
    } catch (err) { log.error('[schedule] legacy import failed', err); }
    startScheduleTicker();
    // Projects with the code graph on refresh it when their repositories move.
    knowledge.startWatching();
    // Graphs nothing uses any more (a worktree that left while CBM was away), once the app has settled.
    setTimeout(() => {
      knowledge.sweepOrphans().catch((err) => log.warn('[knowledge] sweep failed', err.message));
      knowledge.applyConfigDefaults().catch((err) => log.warn('[knowledge] could not apply the CBM defaults', err.message));
      // One file, one graph: the folders inside others leave their graphs; then the project folders are read again.
      knowledge.reconcileExclusions()
        .catch((err) => log.warn('[knowledge] exclusions', err.message))
        .then(() => knowledge.refreshProjectFolders());
    }, 30_000).unref?.();
    // The remote-access switch stays where it was left.
    if (remoteAccessSettings().enabled) startRemoteAccess();

    // Re-index search if FTS table was recreated (e.g. tokenizer config change)
    if (searchFtsRecreated) populateCacheViaWorker();

    // Check for updates after launch
    if (autoUpdater) {
      setTimeout(() => autoUpdater.checkForUpdates().catch((e: Error | null | undefined) => log.error('[updater] check failed:', e?.message || String(e))), 5000);
      // Re-check every 4 hours for long-running sessions
      setInterval(() => autoUpdater.checkForUpdates().catch((e: Error | null | undefined) => log.error('[updater] check failed:', e?.message || String(e))), 4 * 60 * 60 * 1000);
    }

    // The Dock icon: the main window, also when only a file window is open.
    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
      else showWindow(mainWindow);
    });
  }); // end app.whenReady
} // end gotSingleInstanceLock else-branch

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  // Unsaved text that could not be kept is asked about before anything is shut down.
  if (!discardUnkeptDrafts && drafts.failed().length) {
    if (!confirmLosingDrafts(mainWindow)) {
      event.preventDefault();
      appIsQuitting = false;
      return;
    }
    discardUnkeptDrafts = true;
  }
  // The renderer persists raw-terminal descriptors and scrollback during its
  // unload. Do not report the shutdown kills as user-initiated terminal exits,
  // or that renderer cleanup would delete the descriptors before restart.
  appIsQuitting = true;
  // The windows still open come back at the next start.
  freezeOpenWindows();
  remoteTunnels.stop();
  remoteServer.stop();
  stopSessionControl();
  knowledge.stopWatching();
  cbmClient.stop();
  lspManager.stopAll();
  // The IDE servers of the sessions herdr-core keeps running stay in the bridge; the others close.
  shutdownAllMcp({ keep: (sessionId) => isKeptRunning(sessionId) });
  taskManager.shutdown();

  // Close filesystem watcher
  stopProjectsWatcher();

  // Kill all PTY processes on quit. Sessions in herdr-core are left running:
  // Axiboard only stops viewing them, and the next start finds them again.
  for (const [, session] of activeSessions) {
    if (session.exited) continue;
    if (session.pty?.detach) continue;
    try { session.pty.kill(); } catch {}
    endSessionTools(session); // the app may be gone before its exit
  }
  for (const session of stoppedSessions) endSessionTools(session);
  if (hcEngine) { try { hcEngine.close(); } catch {} }
});

// Close SQLite after all windows are closed to avoid "connection is not open" errors
app.on('will-quit', () => {
  // A language server still there after its shutdown and exit messages goes now.
  lspManager.killAll();
  closeDb();
});
