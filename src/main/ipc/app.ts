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
import type { ClaudeAccounts } from '../claude-accounts';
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
  claudeAccounts: Pick<ClaudeAccounts, 'has' | 'configDir' | 'statsFile' | 'each' | 'ids' | 'dir' | 'label' | 'plansDir' | 'projectsRoots'>;
  claudeAccountPrefix: typeof ShellProfilesModule.claudeAccountPrefix;
  app: Pick<App, 'getVersion'>;
  autoUpdater: { checkForUpdates(): unknown; downloadUpdate(): unknown; quitAndInstall(): void } | null;
  unsavedClose: { thenInstall(install: () => void): Promise<void> };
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
  path: Pick<typeof PathModule, 'join' | 'basename' | 'resolve' | 'sep'>;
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

  /** The plans folder of each Claude account, ~/.claude's first. */
  const planDirs = (): string[] => ctx.claudeAccounts.each(id => (id === 'default' ? ctx.PLANS_DIR : ctx.claudeAccounts.plansDir(id))).map(({ path: dir }) => dir);

  // --- IPC: get-plans ---
  // Each plan with the session that wrote it, its folder and project, for the
  // Plans tab's Group, Filter and Sort (plans-source.js, views/plans/plans-list.ts).
  ipcMain.handle('get-plans', () => {
    const { PLANS_DIR, console, dbModule, deleteSearchType, linkPlans, projectResolver, projects, readPlans, upsertSearchEntries } = ctx;
    try {
      const plans = planDirs().flatMap(dir => readPlans(dir).map(plan => (dir === PLANS_DIR ? plan : { ...plan, dir })))
        .sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());

      // Index plans for FTS
      try {
        deleteSearchType('plan');
        upsertSearchEntries(plans.map(p => ({
          // As the list tells them apart (views/plans/plan-key.ts).
          id: p.dir ? `${p.dir}/${p.filename}` : p.filename, type: 'plan', folder: null,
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
  ipcMain.handle('read-plan', (_event: unknown, filename: string, dir?: unknown) => {
    const { PLANS_DIR, console, fs, path } = ctx;
    try {
      const filePath = path.join(planDirs().find(known => known === dir) || PLANS_DIR, path.basename(filename));
      const content = fs.readFileSync(filePath, 'utf8');
      return { content, filePath };
    } catch (err) {
      console.error('Error reading plan:', err);
      return { content: '', filePath: '' };
    }
  });

  // --- IPC: save-plan ---
  ipcMain.handle('save-plan', (_event: unknown, filePath: string, content: string) => {
    const { console, fs, path } = ctx;
    try {
      const resolved = path.resolve(filePath);
      if (!planDirs().some(dir => resolved.startsWith(dir + path.sep))) {
        return { ok: false, error: 'path outside plans directory' };
      }
      fs.writeFileSync(resolved, content, 'utf8');
      return { ok: true };
    } catch (err) {
      console.error('Error saving plan:', err);
      return { ok: false, error: (err as Error).message };
    }
  });

  // The stats and the usage are an account's (claude-accounts.ts): `account` is
  // its id. Left out, it is the app's own, as it was before there were more. One
  // that is not known, or whose folder is gone, has none: never another's, which
  // the page would show under its name.
  const isGone = (account: unknown): boolean => account !== undefined && account !== null && !ctx.claudeAccounts.has(account);
  const GONE = { _error: true, message: 'The folder of this Claude account is not known, or no longer there.' };
  const knownAccount = (account: unknown): string | null => (ctx.claudeAccounts.has(account) ? account : null);
  const statsFileOf = (account: string | null): string => (account ? ctx.claudeAccounts.statsFile(account) : ctx.STATS_CACHE_PATH);

  // --- IPC: get-stats ---
  ipcMain.handle('get-stats', (_event: unknown, account?: unknown) => {
    const { DEFAULT_HARNESS, console, fs, harnessEnabled } = ctx;
    if (!harnessEnabled(DEFAULT_HARNESS) || isGone(account)) return null;
    const statsFile = statsFileOf(knownAccount(account));
    try {
      if (!fs.existsSync(statsFile)) return null;
      const raw = fs.readFileSync(statsFile, 'utf8');
      return JSON.parse(raw);
    } catch (err) {
      console.error('Error reading stats cache:', err);
      return null;
    }
  });

  const statsRefreshes = new Map<string, Promise<unknown>>(); // account → its refresh, while it runs
  ipcMain.handle('refresh-stats', async (_event: unknown, account?: unknown) => {
    const { DEFAULT_HARNESS, SETTING_DEFAULTS, claudeAccountPrefix, cleanPtyEnv, fetchAndTransformUsage, getSetting, harnessEnabled, log, os, pty, refreshStatsCache, resolveShell, runStatsCommand, shellArgs } = ctx;
    if (!harnessEnabled(DEFAULT_HARNESS)) return { stats: null, usage: {} };
    if (isGone(account)) return { stats: null, usage: GONE };
    const id = knownAccount(account);
    const running = statsRefreshes.get(id || '');
    if (running) return running;

    const configDir = id ? ctx.claudeAccounts.configDir(id) : undefined;
    const refresh = (async () => {
      const usagePromise = fetchAndTransformUsage(configDir).catch(() => ({}));
      const result = await refreshStatsCache(statsFileOf(id), () => {
        const globalSettings = getSetting('global') || {};
        const profile = resolveShell(globalSettings.shellProfile || SETTING_DEFAULTS.shellProfile);
        return runStatsCommand({
          spawn: (...args: [string, string[], unknown]) => pty.spawn(...args),
          shell: profile.path,
          args: shellArgs(profile.path, (configDir === undefined ? '' : claudeAccountPrefix(profile.path, configDir)) + 'claude "/stats"', profile.args || []),
          options: {
            name: 'xterm-256color', cols: 120, rows: 40, cwd: os.homedir(),
            env: {
              ...cleanPtyEnv,
              ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {}),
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
    statsRefreshes.set(id || '', refresh);
    try { return await refresh; }
    finally { statsRefreshes.delete(id || ''); }
  });

  // --- IPC: get-usage (lightweight, API-only, no PTY) ---
  // An account's answer is kept for a minute: the status bar asks at every
  // change of session, and the API limits how often it may be asked.
  const USAGE_MAX_AGE_MS = 60 * 1000;
  const usageOf = new Map<string, { at: number; answer: Promise<object> }>();
  ipcMain.handle('get-usage', async (_event: unknown, account?: unknown, force?: unknown) => {
    const { DEFAULT_HARNESS, fetchAndTransformUsage, harnessEnabled, log } = ctx;
    if (!harnessEnabled(DEFAULT_HARNESS)) return {};
    if (isGone(account)) return GONE;
    const id = knownAccount(account);
    try {
      if (!id) return await fetchAndTransformUsage() || {};
      let kept = usageOf.get(id);
      if (!kept || force === true || Date.now() - kept.at >= USAGE_MAX_AGE_MS) {
        kept = { at: Date.now(), answer: fetchAndTransformUsage(ctx.claudeAccounts.configDir(id)) };
        usageOf.set(id, kept);
      }
      return await kept.answer || {};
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
    const { CLAUDE_DIR, PROJECTS_DIR, claudeAccounts, console, deleteSearchType, deriveProjectPath, folderToShortPath, fs, getSetting, path, scanMdFiles, upsertSearchEntries } = ctx;
    const global = getSetting('global') || {};
    const hiddenProjects = new Set(global.hiddenProjects || []);

    // --- Global files ---
    const globalFiles = claudeAccounts.each(id => (id === 'default' ? CLAUDE_DIR : claudeAccounts.dir(id)))
      .flatMap(({ id, path: dir }) => scanMdFiles(dir).map(f => ({ ...f, displayPath: claudeAccounts.label(id) })));

    // --- Per-project files ---
    const projects: Array<{ folder: string; projectPath: string; shortName: string; files: Array<MdFile & { displayPath: string; source?: string }> }> = [];
    // A project used with more than one account is one group, with the files of them all.
    const groups = new Map<string, (typeof projects)[number]>();
    try {
      for (const { id, root } of claudeAccounts.projectsRoots()) {
        if (!fs.existsSync(root)) continue;
        const home = claudeAccounts.label(id);
        const folders = fs.readdirSync(root, { withFileTypes: true })
          .filter(d => d.isDirectory() && d.name !== '.git')
          .map(d => d.name);

        for (const folder of folders) {
          const folderPath = path.join(root, folder);
          const projectPath = deriveProjectPath(folderPath, folder);
          if (projectPath && hiddenProjects.has(projectPath)) continue;

          // Use same 2-deep short path as Sessions tab (e.g. "dev/my-app")
          // Splits on both separators — `cwd` is backslash-separated on Windows,
          // where splitting on '/' alone left the whole path as one segment.
          const shortName = projectPath
            ? projectPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/')
            : folderToShortPath(folder);
          const known = projectPath ? groups.get(projectPath) : undefined;
          const files: Array<MdFile & { displayPath: string; source?: string }> = known?.files || [];
          const seenPaths = new Set(files.map(f => f.filePath));

          // 1. ~/.claude/projects/{folder}/ — claude-home .md files
          const claudeHomeFiles = scanMdFiles(folderPath);
          for (const f of claudeHomeFiles) {
            files.push({ ...f, displayPath: home, source: 'claude-home' });
            seenPaths.add(f.filePath);
          }
          // memory/MEMORY.md
          const memoryDir = path.join(folderPath, 'memory');
          const memoryFiles = scanMdFiles(memoryDir);
          for (const f of memoryFiles) {
            files.push({ ...f, displayPath: home, source: 'claude-home' });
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

          if (files.length > 0 && !known) {
            const group = { folder: root === PROJECTS_DIR ? folder : folderPath, projectPath: projectPath || '', shortName, files };
            projects.push(group);
            if (projectPath) groups.set(projectPath, group);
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
    if (ctx.autoUpdater) void ctx.unsavedClose.thenInstall(() => ctx.autoUpdater?.quitAndInstall());
  });
}
