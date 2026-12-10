// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's IPC handlers: the clipboard, the unsaved-changes question, the
// plans, the stats and the CLIs' usage, the memories, the opened files, the
// app's version, the licences and the updater. Moved from main.js unchanged.
// register() is called where main.js registered the first of them; main.js's
// state is read through `ctx`'s getters when a window or a phone asks (its
// lets where the handler reads or sets them).

/** The two methods of Electron's ipcMain that register uses. */
interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
  on(channel: string, listener: (...args: never[]) => unknown): unknown;
}

import type { App, BrowserWindow, Clipboard, IpcMainInvokeEvent } from 'electron';
import type * as FsModule from 'fs';
import type * as NodePty from 'node-pty';
import type * as OsModule from 'os';
import type * as PathModule from 'path';
import type * as ClaudeAuthModule from '../claude-auth';
import type * as CodexAuthModule from '../codex-auth';
import type { createLicenseDocuments } from '../license-documents';
import type * as OpenedFilesModule from '../opened-files';
import type * as PlansSourceModule from '../plans-source';
import type * as ShellProfilesModule from '../shell-profiles';
import type * as StatsRefreshModule from '../stats-refresh';

/** The opened files as the setting keeps them (opened-files.ts). */
type OpenedFilesState = ReturnType<typeof OpenedFilesModule.normalizeOpenedFiles>;

/** The global settings these handlers read. */
interface GlobalSettings {
  hiddenProjects?: string[];
  shellProfile?: string | null;
  [key: string]: unknown;
}

/** A .md file found by scanMdFiles. */
interface MdFile {
  filename: string;
  filePath: string;
  modified: string;
}

/** A question box's options, as these handlers build them (Electron's MessageBoxOptions). */
interface MessageBox {
  type: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: boolean;
}

export interface AppDeps {
  app: Pick<App, 'getVersion'>;
  autoUpdater: { checkForUpdates(): unknown; downloadUpdate(): unknown; quitAndInstall(): void } | null;
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  CLAUDE_DIR: string;
  cleanPtyEnv: Record<string, string>;
  clipboard: Pick<Clipboard, 'writeText'>;
  codexAuth: Pick<typeof CodexAuthModule, 'fetchAndTransformUsage'>;
  console: Pick<Console, 'error'>;
  dbModule: {
    getSlugSessions(): Parameters<typeof PlansSourceModule.linkPlans>[1];
    listProjects(): Parameters<typeof PlansSourceModule.projectResolver>[0];
  };
  DEFAULT_HARNESS: string;
  deleteSearchType(type: string): unknown;
  deriveProjectPath(folderPath: string, folder: string): string | null | undefined;
  describeOpenedFilesState(state: OpenedFilesState): object;
  dialog: { showMessageBox(...args: [BrowserWindow, MessageBox] | [MessageBox]): Promise<{ response: number }> };
  fetchAndTransformUsage: typeof ClaudeAuthModule.fetchAndTransformUsage;
  folderToShortPath(folder: string): string;
  fs: Pick<typeof FsModule, 'existsSync' | 'readFileSync' | 'writeFileSync' | 'readdirSync' | 'statSync'>;
  getSetting(key: 'global'): GlobalSettings | null | undefined;
  harnessEnabled(id: string): boolean;
  indexOpenedFiles(state: OpenedFilesState): void;
  licenseDocuments: ReturnType<typeof createLicenseDocuments>;
  linkPlans: typeof PlansSourceModule.linkPlans;
  log: { error(...args: unknown[]): void; warn(...args: unknown[]): void };
  mainWindow: BrowserWindow | null;
  openedFiles: typeof OpenedFilesModule;
  os: Pick<typeof OsModule, 'homedir'>;
  path: Pick<typeof PathModule, 'join' | 'basename' | 'resolve'>;
  PLANS_DIR: string;
  projectResolver: typeof PlansSourceModule.projectResolver;
  projects: { projectForCwd: NonNullable<Parameters<typeof PlansSourceModule.projectResolver>[1]> };
  PROJECTS_DIR: string;
  pty: { spawn(file: string, args: string[], options: unknown): NodePty.IPty };
  readOpenedFilesState(): OpenedFilesState;
  readPlans: typeof PlansSourceModule.readPlans;
  refreshStatsCache: typeof StatsRefreshModule.refreshStatsCache;
  resolveShell: typeof ShellProfilesModule.resolveShell;
  runStatsCommand: typeof StatsRefreshModule.runStatsCommand;
  saveOpenedFilesState(state: OpenedFilesState, options?: { reindex?: boolean }): object;
  scanMdFiles(dir: string): MdFile[];
  SETTING_DEFAULTS: { shellProfile?: string | null };
  shellArgs: typeof ShellProfilesModule.shellArgs;
  STATS_CACHE_PATH: string;
  statsRefreshInFlight: Promise<unknown> | null;
  upsertSearchEntries(entries: Array<{ id: string; type: string; folder: string | null; title: string; body: string }>): unknown;
}

export function register(ipcMain: IpcMainLike, ctx: AppDeps): void {
  // --- IPC: clipboard write ---
  // The renderer's navigator.clipboard.writeText is gated on focus/user-activation and
  // is flaky-to-dead on Linux/Wayland (Ozone). The main-process clipboard has no such
  // strings attached, so all terminal copies go through here.
  ipcMain.handle('clipboard-write-text', (_event: unknown, text: unknown) => {
    const { clipboard } = ctx;
    if (typeof text === 'string') clipboard.writeText(text);
  });

  // An editor with unsaved changes is about to show another file or close:
  // Save, Don't Save or Cancel, asked over the window that asked.
  ipcMain.handle('confirm-unsaved-changes', async (event: IpcMainInvokeEvent | null | undefined, fileName: unknown) => {
    const { BrowserWindow, dialog } = ctx;
    const sender = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
    const win = sender && !sender.isDestroyed() ? sender : ctx.mainWindow;
    const name = typeof fileName === 'string' && fileName ? fileName : 'this file';
    const options: MessageBox = {
      type: 'warning',
      message: `Do you want to save the changes you made to ${name}?`,
      detail: 'Your changes will be lost if you don\'t save them.',
      buttons: ['Save', 'Don\'t Save', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    };
    const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return ['save', 'discard', 'cancel'][response] || 'cancel';
  });

  // --- IPC: get-plans ---
  // Each plan with the session that wrote it, its folder and project, for the
  // Plans tab's Group, Filter and Sort (plans-source.js, views/plans/plans-list.ts).
  ipcMain.handle('get-plans', () => {
    const { PLANS_DIR, console, dbModule, deleteSearchType, linkPlans, projectResolver, projects, readPlans, upsertSearchEntries } = ctx;
    try {
      const plans = readPlans(PLANS_DIR);

      // Index plans for FTS
      try {
        deleteSearchType('plan');
        upsertSearchEntries(plans.map(p => ({
          id: p.filename, type: 'plan', folder: null,
          title: p.title,
          body: p.content,
        })));
      } catch {}

      let slugSessions: Parameters<typeof PlansSourceModule.linkPlans>[1] = [];
      let projectRows: Parameters<typeof PlansSourceModule.projectResolver>[0] = [];
      try {
        slugSessions = dbModule.getSlugSessions();
        projectRows = dbModule.listProjects();
      } catch (err) {
        console.error('Error linking plans to sessions:', err);
      }
      return linkPlans(plans, slugSessions, projectResolver(projectRows, projects.projectForCwd));
    } catch (err) {
      console.error('Error reading plans:', err);
      return [];
    }
  });

  // --- IPC: read-plan ---
  ipcMain.handle('read-plan', (_event: unknown, filename: string) => {
    const { PLANS_DIR, console, fs, path } = ctx;
    try {
      const filePath = path.join(PLANS_DIR, path.basename(filename));
      const content = fs.readFileSync(filePath, 'utf8');
      return { content, filePath };
    } catch (err) {
      console.error('Error reading plan:', err);
      return { content: '', filePath: '' };
    }
  });

  // --- IPC: save-plan ---
  ipcMain.handle('save-plan', (_event: unknown, filePath: string, content: string) => {
    const { PLANS_DIR, console, fs, path } = ctx;
    try {
      const resolved = path.resolve(filePath);
      if (!resolved.startsWith(PLANS_DIR)) {
        return { ok: false, error: 'path outside plans directory' };
      }
      fs.writeFileSync(resolved, content, 'utf8');
      return { ok: true };
    } catch (err) {
      console.error('Error saving plan:', err);
      return { ok: false, error: (err as Error).message };
    }
  });

  // --- IPC: get-stats ---
  ipcMain.handle('get-stats', () => {
    const { DEFAULT_HARNESS, STATS_CACHE_PATH, console, fs, harnessEnabled } = ctx;
    if (!harnessEnabled(DEFAULT_HARNESS)) return null;
    try {
      if (!fs.existsSync(STATS_CACHE_PATH)) return null;
      const raw = fs.readFileSync(STATS_CACHE_PATH, 'utf8');
      return JSON.parse(raw);
    } catch (err) {
      console.error('Error reading stats cache:', err);
      return null;
    }
  });

  ipcMain.handle('refresh-stats', async () => {
    const { DEFAULT_HARNESS, SETTING_DEFAULTS, STATS_CACHE_PATH, cleanPtyEnv, fetchAndTransformUsage, getSetting, harnessEnabled, log, os, pty, refreshStatsCache, resolveShell, runStatsCommand, shellArgs } = ctx;
    if (!harnessEnabled(DEFAULT_HARNESS)) return { stats: null, usage: {} };
    if (ctx.statsRefreshInFlight) return ctx.statsRefreshInFlight;

    ctx.statsRefreshInFlight = (async () => {
      const usagePromise = fetchAndTransformUsage().catch(() => ({}));
      const result = await refreshStatsCache(STATS_CACHE_PATH, () => {
        const globalSettings = getSetting('global') || {};
        const profile = resolveShell(globalSettings.shellProfile || SETTING_DEFAULTS.shellProfile);
        return runStatsCommand({
          spawn: (...args: [string, string[], unknown]) => pty.spawn(...args),
          shell: profile.path,
          args: shellArgs(profile.path, 'claude "/stats"', profile.args || []),
          options: {
            name: 'xterm-256color', cols: 120, rows: 40, cwd: os.homedir(),
            env: {
              ...cleanPtyEnv,
              TERM: 'xterm-256color', COLORTERM: 'truecolor',
              TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.6.6',
              FORCE_COLOR: '3', ITERM_SESSION_ID: '1',
            },
          },
        });
      });
      if (result.statsError) log.warn('Error refreshing stats:', result.statsError);
      return { ...result, usage: await usagePromise || {} };
    })();
    try { return await ctx.statsRefreshInFlight; }
    finally { ctx.statsRefreshInFlight = null; }
  });

  // --- IPC: get-usage (lightweight, API-only, no PTY) ---
  ipcMain.handle('get-usage', async () => {
    const { DEFAULT_HARNESS, fetchAndTransformUsage, harnessEnabled, log } = ctx;
    if (!harnessEnabled(DEFAULT_HARNESS)) return {};
    try {
      return await fetchAndTransformUsage() || {};
    } catch (err) {
      log.error('Error fetching usage:', err);
      return {};
    }
  });

  // --- IPC: get-codex-usage --- (same idea for the codex account)
  ipcMain.handle('get-codex-usage', async () => {
    const { codexAuth, harnessEnabled, log } = ctx;
    // Nothing is fetched for a CLI the user switched off, or one that was never
    // signed in — no request, no error surfaced.
    if (!harnessEnabled('codex')) return {};
    try {
      return await codexAuth.fetchAndTransformUsage() || {};
    } catch (err) {
      log.error('Error fetching codex usage:', err);
      return {};
    }
  });

  ipcMain.handle('get-memories', () => {
    const { CLAUDE_DIR, PROJECTS_DIR, console, deleteSearchType, deriveProjectPath, folderToShortPath, fs, getSetting, path, scanMdFiles, upsertSearchEntries } = ctx;
    const global = getSetting('global') || {};
    const hiddenProjects = new Set(global.hiddenProjects || []);

    // --- Global files ---
    const globalFiles = scanMdFiles(CLAUDE_DIR).map(f => ({ ...f, displayPath: '~/.claude' }));

    // --- Per-project files ---
    const projects: Array<{ folder: string; projectPath: string; shortName: string; files: Array<MdFile & { displayPath: string; source?: string }> }> = [];
    try {
      if (fs.existsSync(PROJECTS_DIR)) {
        const folders = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })
          .filter(d => d.isDirectory() && d.name !== '.git')
          .map(d => d.name);

        for (const folder of folders) {
          const folderPath = path.join(PROJECTS_DIR, folder);
          const projectPath = deriveProjectPath(folderPath, folder);
          if (projectPath && hiddenProjects.has(projectPath)) continue;

          // Use same 2-deep short path as Sessions tab (e.g. "dev/my-app")
          // Splits on both separators — `cwd` is backslash-separated on Windows,
          // where splitting on '/' alone left the whole path as one segment.
          const shortName = projectPath
            ? projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/')
            : folderToShortPath(folder);
          const files: Array<MdFile & { displayPath: string; source?: string }> = [];
          const seenPaths = new Set();

          // 1. ~/.claude/projects/{folder}/ — claude-home .md files
          const claudeHomeFiles = scanMdFiles(folderPath);
          for (const f of claudeHomeFiles) {
            files.push({ ...f, displayPath: '~/.claude', source: 'claude-home' });
            seenPaths.add(f.filePath);
          }
          // memory/MEMORY.md
          const memoryDir = path.join(folderPath, 'memory');
          const memoryFiles = scanMdFiles(memoryDir);
          for (const f of memoryFiles) {
            files.push({ ...f, displayPath: '~/.claude', source: 'claude-home' });
            seenPaths.add(f.filePath);
          }

          // 2. {projectPath}/ — project root CLAUDE.md, agents.md
          if (projectPath) {
            for (const name of ['CLAUDE.md', 'GEMINI.md', 'agents.md']) {
              const fp = path.join(projectPath, name);
              try {
                if (fs.existsSync(fp)) {
                  const content = fs.readFileSync(fp, 'utf8').trim();
                  if (content && !seenPaths.has(fp)) {
                    const stat = fs.statSync(fp);
                    files.push({ filename: name, filePath: fp, modified: stat.mtime.toISOString(), displayPath: shortName + '/', source: 'project' });
                    seenPaths.add(fp);
                  }
                }
              } catch {}
            }

            // 3. {projectPath}/.claude/ — commands/*.md and other .md files
            const dotClaudeDir = path.join(projectPath, '.claude');
            const dotClaudeFiles = scanMdFiles(dotClaudeDir);
            for (const f of dotClaudeFiles) {
              if (!seenPaths.has(f.filePath)) {
                files.push({ ...f, displayPath: shortName + '/.claude/', source: 'project' });
                seenPaths.add(f.filePath);
              }
            }
            // commands/*.md
            const commandsDir = path.join(dotClaudeDir, 'commands');
            const commandFiles = scanMdFiles(commandsDir);
            for (const f of commandFiles) {
              if (!seenPaths.has(f.filePath)) {
                files.push({ ...f, displayPath: shortName + '/.claude/commands/', source: 'project' });
                seenPaths.add(f.filePath);
              }
            }
          }

          if (files.length > 0) {
            projects.push({ folder, projectPath: projectPath || '', shortName, files });
          }
        }
      }
    } catch (err) {
      console.error('Error scanning memories:', err);
    }

    // Sort projects by most recent file modified date
    projects.sort((a, b) => {
      const aMax = Math.max(...a.files.map(f => new Date(f.modified).getTime()));
      const bMax = Math.max(...b.files.map(f => new Date(f.modified).getTime()));
      return bMax - aMax;
    });

    const result = { global: { files: globalFiles }, projects };

    // Index all files for FTS
    try {
      deleteSearchType('memory');
      const allFiles = [
        ...globalFiles.map(f => ({ ...f, label: 'Global' })),
        ...projects.flatMap(p => p.files.map(f => ({ ...f, label: p.shortName }))),
      ];
      upsertSearchEntries(allFiles.map(f => ({
        id: f.filePath, type: 'memory', folder: null,
        title: f.label + ' ' + f.filename,
        body: fs.readFileSync(f.filePath, 'utf8'),
      })));
    } catch {}

    return result;
  });

  // --- IPC: read-memory ---
  ipcMain.handle('read-memory', (_event: unknown, filePath: string) => {
    const { CLAUDE_DIR, console, fs, path } = ctx;
    try {
      const resolved = path.resolve(filePath);
      // Allow paths under ~/.claude/ or any .md file that exists
      if (!resolved.endsWith('.md')) return '';
      if (!resolved.startsWith(CLAUDE_DIR) && !fs.existsSync(resolved)) return '';
      return fs.readFileSync(resolved, 'utf8');
    } catch (err) {
      console.error('Error reading memory file:', err);
      return '';
    }
  });

  // --- IPC: save-memory ---
  ipcMain.handle('save-memory', (_event: unknown, filePath: string, content: string) => {
    const { console, fs, path } = ctx;
    try {
      const resolved = path.resolve(filePath);
      if (!resolved.endsWith('.md')) return { ok: false, error: 'not a .md file' };
      if (!fs.existsSync(resolved)) return { ok: false, error: 'file does not exist' };
      fs.writeFileSync(resolved, content, 'utf8');
      return { ok: true };
    } catch (err) {
      console.error('Error saving memory file:', err);
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('get-opened-files', () => {
    const { describeOpenedFilesState, indexOpenedFiles, readOpenedFilesState } = ctx;
    const state = readOpenedFilesState();
    indexOpenedFiles(state);
    return describeOpenedFilesState(state);
  });

  ipcMain.handle('add-opened-files', (_event: unknown, paths: unknown) => {
    const { describeOpenedFilesState, openedFiles, readOpenedFilesState, saveOpenedFilesState } = ctx;
    const { files, rejected } = openedFiles.checkDroppedPaths(paths);
    const state = files.length ? openedFiles.addOpened(readOpenedFilesState(), files) : readOpenedFilesState();
    const described = files.length ? saveOpenedFilesState(state, { reindex: true }) : describeOpenedFilesState(state);
    return { ...described, added: files, rejected };
  });

  ipcMain.handle('remove-opened-file', (_event: unknown, filePath: string) => {
    const { describeOpenedFilesState, openedFiles, readOpenedFilesState, saveOpenedFilesState } = ctx;
    if (!openedFiles.isFilePath(filePath)) return describeOpenedFilesState(readOpenedFilesState());
    return saveOpenedFilesState(openedFiles.removeOpened(readOpenedFilesState(), filePath), { reindex: true });
  });

  ipcMain.handle('set-file-pinned', (_event: unknown, filePath: string, pinned: unknown) => {
    const { describeOpenedFilesState, openedFiles, readOpenedFilesState, saveOpenedFilesState } = ctx;
    if (!openedFiles.isFilePath(filePath)) return describeOpenedFilesState(readOpenedFilesState());
    return saveOpenedFilesState(openedFiles.setPinned(readOpenedFilesState(), filePath, !!pinned));
  });

  ipcMain.handle('move-pinned-file', (_event: unknown, filePath: string, toIndex: number) => {
    const { describeOpenedFilesState, openedFiles, readOpenedFilesState, saveOpenedFilesState } = ctx;
    if (!openedFiles.isFilePath(filePath)) return describeOpenedFilesState(readOpenedFilesState());
    return saveOpenedFilesState(openedFiles.movePinned(readOpenedFilesState(), filePath, toIndex));
  });

  ipcMain.handle('set-files-project-pinned', (_event: unknown, key: string, pinned: unknown) =>
    ctx.saveOpenedFilesState(ctx.openedFiles.setProjectPinned(ctx.readOpenedFilesState(), key, !!pinned)));

  ipcMain.handle('move-pinned-files-project', (_event: unknown, key: string, toIndex: number) =>
    ctx.saveOpenedFilesState(ctx.openedFiles.movePinnedProject(ctx.readOpenedFilesState(), key, toIndex)));

  // --- IPC: app version ---
  ipcMain.handle('get-app-version', () => ctx.app.getVersion());

  ipcMain.handle('license-documents-list', () => ctx.licenseDocuments.list());

  ipcMain.handle('license-documents-read', (_event: unknown, id: string) => ctx.licenseDocuments.read(id));

  ipcMain.handle('license-documents-open', (_event: unknown, id: string) => ctx.licenseDocuments.open(id));

  // --- IPC: auto-updater ---
  ipcMain.handle('updater-check', () => {
    if (!ctx.autoUpdater) return { available: false, dev: true };
    return ctx.autoUpdater.checkForUpdates();
  });

  ipcMain.handle('updater-download', () => {
    if (!ctx.autoUpdater) return;
    return ctx.autoUpdater.downloadUpdate();
  });

  ipcMain.handle('updater-install', () => {
    if (!ctx.autoUpdater) return;
    ctx.autoUpdater.quitAndInstall();
  });
}
