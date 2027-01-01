// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects' and tracks' IPC handlers: the folder picker, a project added,
// hidden, made, changed or deleted, its icon and folders, a session's place in
// a project or track, the tracks, and the projects' lists. Moved from main.js
// unchanged. register() is called where main.js registered the first of them;
// main.js's state is read through `ctx`'s getters when a window or a phone
// asks (its lets where the handler reads them), and the wrappers (guarded,
// trustingNewFolders) when the handlers are registered.

/** The two methods of Electron's ipcMain that register uses. */
interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
  on(channel: string, listener: (...args: never[]) => unknown): unknown;
}

import { randomUUID } from 'crypto';
import type { BrowserWindow, IpcMainInvokeEvent, OpenDialogOptions, OpenDialogReturnValue } from 'electron';
import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import type * as ProjectsModule from '../projects';
import type { Checked, Guarded } from './handler-types';
import { messageIn } from '../../common/unknown-values';
import { maybe } from '../../common/maybe';
import { atMostEvery } from '../../../shared/src/at-most-every';

type Projects = typeof ProjectsModule;

/** The global settings these handlers read and write: the hidden projects. */
interface GlobalSettings {
  hiddenProjects?: string[];
  hiddenProjectTimestamps?: Record<string, number>;
  [key: string]: unknown;
}

/** A session in main.js's activeSessions, as these handlers read it. */
interface ActiveSession {
  isPlainTerminal?: boolean;
  projectId?: string | null;
  trackId?: string | null;
  formerTrackName?: string;
  exited?: boolean;
  stopRequested?: boolean;
  pty: { kill(): void; relabel?(labels: Record<string, string>): void };
}

/** The folder picker's options: with no folder to start in, Electron takes an undefined one as missing. */
type PickerOptions = Omit<OpenDialogOptions, 'defaultPath'> & { defaultPath?: string | undefined };

export interface ProjectsDeps {
  activeSessions: Map<string, ActiveSession>;
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  buildProjectsFromCache: Checked<(showArchived: unknown) => unknown>;
  console: Pick<Console, 'error'>;
  dbModule: {
    getProject(id: string): { root?: string } | null | undefined;
    getTrack(id: string): { projectId: string; name: string } | null | undefined;
    setSessionAssignment(sessionId: string, projectId: string, trackId: string): unknown;
    withImmediateTransaction<T>(fn: () => T): T;
  };
  deleteCachedFolder: Checked<(folder: string) => unknown>;
  deleteSearchFolder: Checked<(folder: string) => unknown>;
  deleteSetting: Checked<(key: string) => unknown>;
  /** Electron's folder picker, over the window that asked: all it needs of one is which. */
  dialog: { showOpenDialog(window: Pick<BrowserWindow, 'id'> | null, options: PickerOptions): Promise<OpenDialogReturnValue> };
  encodeProjectPath: Checked<(projectPath: string) => string>;
  fs: Pick<typeof FsModule, 'statSync' | 'existsSync' | 'mkdirSync' | 'readdirSync' | 'writeFileSync'>;
  getSetting: {
    call(key: 'global'): GlobalSettings | null | undefined;
    call(key: string): unknown;
  }['call'];
  guarded: Guarded;
  hasPendingLaunches: () => boolean;
  isCachePopulated: () => boolean;
  isSearchIndexPopulated: () => boolean;
  LAST_ADDED_FOLDER_KEY: string;
  log: { error(...args: unknown[]): void };
  mainWindow: BrowserWindow | null;
  notifyRendererProjectsChanged: Checked<(scope?: string) => void>;
  opencodeTools: { settingsChanged(): void };
  path: Pick<typeof PathModule, 'join'>;
  pickerStartFolder: Checked<(folders: readonly unknown[]) => string | undefined>;
  populateCacheViaWorker: () => unknown;
  projectFolderPaths: Checked<(projectId: string) => string[]>;
  projects: Projects;
  PROJECTS_DIR: string;
  reconcileCacheFromFilesystem: () => unknown;
  refreshFolder: Checked<(folder: string) => unknown>;
  renderProjectIcon: Checked<(name: string, base64: string) => Promise<{ error?: string; png?: unknown }>>;
  sessionIndexer: { initialComplete: boolean };
  setSetting: Checked<(key: string, value: unknown) => unknown>;
  sweepPendingLaunches: () => unknown;
  trustFolders: Checked<(folders: Array<string | null | undefined>) => void>;
  trustingNewFolders<A extends unknown[], R>(fn: (id: string, ...args: A) => Promise<R>): (id: string, ...args: A) => Promise<R>;
}

/**
 * A project the user adds again is shown again. The saved settings are read and
 * written in one transaction: the indexing worker saves them too (it restores a
 * project that gets a new session), and its write must not be lost.
 */
function unhideProject(ctx: ProjectsDeps, projectPath: string): void {
  ctx.dbModule.withImmediateTransaction(() => {
    const global = ctx.getSetting('global') || {};
    if (!global.hiddenProjects?.includes(projectPath)) return;
    global.hiddenProjects = global.hiddenProjects.filter((p) => p !== projectPath);
    // A damaged setting may hold something else here, which stays as it is.
    const times: unknown = global.hiddenProjectTimestamps;
    if (typeof times === 'object' && times) Reflect.deleteProperty(times, projectPath);
    ctx.setSetting('global', global);
  });
}

/** A project the user removes goes to the hidden ones, with the time it was hidden, in one transaction as above. */
function hideProject(ctx: ProjectsDeps, projectPath: string): void {
  ctx.dbModule.withImmediateTransaction(() => {
    const global = ctx.getSetting('global') || {};
    const hidden = global.hiddenProjects || [];
    if (!hidden.includes(projectPath)) hidden.push(projectPath);
    global.hiddenProjects = hidden;
    global.hiddenProjectTimestamps = { ...(global.hiddenProjectTimestamps || {}), [projectPath]: Date.now() };
    ctx.setSetting('global', global);
  });
}

/**
 * The check of every session folder a list asks for, once every 30 seconds however many lists are asked for. Each window
 * and each device asks for them after every change, and a check that finds one is a change itself: without a rest, the
 * lists and the checks kept each other going while any session wrote. What is written meanwhile is not waited for: the
 * watchers (app/projects-watcher.ts, app/harness-watchers.ts) index its folder, and this only finds what they missed.
 */
const FOLDER_CHECK_REST_MS = 30_000;
const restingFolderCheck = (ctx: ProjectsDeps) =>
  atMostEvery({
    run: () => {
      ctx.reconcileCacheFromFilesystem();
    },
    restMs: FOLDER_CHECK_REST_MS,
    // It never keeps the process from ending.
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout: (timer) => clearTimeout(timer) },
    onError: (err) => ctx.console.error('Error checking the session folders:', err),
  });

const browseFolders = async (ctx: ProjectsDeps, event: IpcMainInvokeEvent, lastAdded: unknown, several: boolean): Promise<string[] | null> => {
  const { BrowserWindow, LAST_ADDED_FOLDER_KEY, dialog, getSetting, pickerStartFolder } = ctx;
  // On the window that asked: a project's Settings can be in a window of its own.
  const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) || ctx.mainWindow, {
    properties: ['openDirectory', 'createDirectory', ...(several ? ['multiSelections' as const] : [])],
    title: several ? 'Select Project Folders' : 'Select Project Folder',
    // The caller's last folder (the project's), else the last one added anywhere.
    defaultPath: pickerStartFolder([lastAdded, getSetting(LAST_ADDED_FOLDER_KEY)]),
  });
  return result.canceled || !result.filePaths.length ? null : result.filePaths;
};

/** Seed a minimal .jsonl so deriveProjectPath can read the cwd. */
function seedTranscript({ fs, path }: ProjectsDeps, folderPath: string, projectPath: string): void {
  if (!fs.readdirSync(folderPath).some((f) => f.endsWith('.jsonl'))) {
    const seedId = randomUUID();
    const seedFile = path.join(folderPath, seedId + '.jsonl');
    const now = new Date().toISOString();
    const line = JSON.stringify({ type: 'user', cwd: projectPath, sessionId: seedId, uuid: randomUUID(), timestamp: now, message: { role: 'user', content: 'New project' } });
    fs.writeFileSync(seedFile, line + '\n');
  }
}

async function addProject(ctx: ProjectsDeps, projectPath: string): Promise<object> {
  const { LAST_ADDED_FOLDER_KEY, PROJECTS_DIR, encodeProjectPath, fs, notifyRendererProjectsChanged, path, refreshFolder, setSetting } = ctx;
  try {
    // Validate the path exists and is a directory
    const stat = fs.statSync(projectPath);
    if (!stat.isDirectory()) return { error: 'Path is not a directory' };

    unhideProject(ctx, projectPath);

    // Create the corresponding folder in ~/.claude/projects/ so it persists
    const folder = encodeProjectPath(projectPath);
    const folderPath = path.join(PROJECTS_DIR, folder);
    if (!fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true });
    }

    seedTranscript(ctx, folderPath, projectPath);

    // Immediately index the new folder so it's in cache before frontend renders
    await refreshFolder(folder);
    notifyRendererProjectsChanged();
    setSetting(LAST_ADDED_FOLDER_KEY, projectPath);

    return { ok: true, folder, projectPath };
  } catch (err) {
    return { error: messageIn(err) };
  }
}

function assignSession(ctx: ProjectsDeps, sessionId: string, projectId: string | null | undefined, trackId: string | null | undefined): unknown {
  const { activeSessions, projects } = ctx;
  const cleanProjectId = projectId || null;
  const cleanTrackId = trackId || null;
  const result = projects.assignSession(sessionId, cleanProjectId, cleanTrackId);
  // The live session follows: a terminal, and a CLI that has said nothing yet, are listed where this says. So are they
  // after a restart, which reads the labels herdr-core keeps first (hc-adopt.ts).
  const session = result.error ? undefined : activeSessions.get(sessionId);
  if (session) {
    session.projectId = cleanProjectId;
    session.trackId = cleanProjectId ? cleanTrackId : null;
    session.pty.relabel?.({ projectId: cleanProjectId ?? '', trackId: session.trackId ?? '' });
  }
  return result;
}

/** Raw terminals have no transcript row, but participate in track deletion. */
function fileTerminals({ activeSessions, dbModule }: ProjectsDeps, trackId: string, projectId: string): void {
  for (const [sid, session] of activeSessions) {
    if (session.trackId === trackId && session.isPlainTerminal) dbModule.setSessionAssignment(sid, projectId, trackId);
  }
}

interface DeletedTrack {
  id: string;
  name: string;
  archiveSessions: boolean;
  /** The sessions that were filed in it. */
  affected: ReadonlySet<unknown>;
}

/** The open sessions of a deleted track leave it, and stop when they are archived with it. */
function leaveTrack({ activeSessions, log }: ProjectsDeps, { id, name, archiveSessions, affected }: DeletedTrack): void {
  for (const [sid, session] of activeSessions) {
    if (session.trackId !== id && !affected.has(sid)) continue;
    session.trackId = null;
    session.formerTrackName = name;
    if (archiveSessions && !session.exited) {
      session.stopRequested = true;
      try {
        session.pty.kill();
      } catch (error) {
        log.error('[delete-track] stop failed', error);
      }
    }
  }
}

function deleteTrack(ctx: ProjectsDeps, id: string, options: { archiveSessions?: unknown }): unknown {
  const { dbModule, projects } = ctx;
  const track = dbModule.getTrack(id);
  if (!track) return { error: 'Track not found' };
  const archiveSessions = options.archiveSessions === true;
  fileTerminals(ctx, id, track.projectId);
  const result = projects.deleteTrack(id, { archiveSessions });
  if (result.error) return result;
  leaveTrack(ctx, { id, name: track.name, archiveSessions, affected: new Set(result.sessionIds) });
  return result;
}

function listProjects(ctx: ProjectsDeps, folderCheck: { ask(): void }, showArchived: unknown): unknown {
  const { buildProjectsFromCache, console, hasPendingLaunches, isCachePopulated, isSearchIndexPopulated, populateCacheViaWorker, reconcileCacheFromFilesystem, sessionIndexer, sweepPendingLaunches } = ctx;
  try {
    const needsPopulate = !sessionIndexer.initialComplete && (!isCachePopulated() || !isSearchIndexPopulated());

    if (needsPopulate) {
      populateCacheViaWorker();
      return [];
    }

    // Pick up folders changed while the app was closed, or never indexed by an
    // older build, so sessions/worktrees don't silently go missing.
    if (sessionIndexer.initialComplete) folderCheck.ask();
    else reconcileCacheFromFilesystem();
    // Backstop for a dropped fs.watch event: a session waiting for its
    // transcript would otherwise stay stuck under its temporary id. Only runs
    // while something is actually waiting.
    if (hasPendingLaunches()) sweepPendingLaunches();
    return buildProjectsFromCache(showArchived);
  } catch (err) {
    console.error('Error listing projects:', err);
    return [];
  }
}

function registerPickers(ipcMain: IpcMainLike, ctx: ProjectsDeps): void {
  // --- IPC: browse-folder ---
  ipcMain.handle('browse-folder', async (event: IpcMainInvokeEvent, lastAdded: unknown) => (await browseFolders(ctx, event, lastAdded, false))?.[0] ?? null);
  // --- IPC: browse-folders --- the same picker, with several folders at once (Attach folder, New project).
  ipcMain.handle('browse-folders', (event: IpcMainInvokeEvent, lastAdded: unknown) => browseFolders(ctx, event, lastAdded, true));
}

function registerAddRemove(ipcMain: IpcMainLike, ctx: ProjectsDeps): void {
  // --- IPC: add-project ---
  ipcMain.handle('add-project', (_event: unknown, projectPath: string) => addProject(ctx, projectPath));
  // --- IPC: remove-project ---
  ipcMain.handle('remove-project', (_event: unknown, projectPath: string) => {
    const { deleteCachedFolder, deleteSearchFolder, deleteSetting, encodeProjectPath, notifyRendererProjectsChanged, opencodeTools } = ctx;
    try {
      hideProject(ctx, projectPath);

      // Clean up DB cache and search index for this folder
      const folder = encodeProjectPath(projectPath);
      deleteCachedFolder(folder);
      deleteSearchFolder(folder);
      deleteSetting('project:' + projectPath);
      opencodeTools.settingsChanged();

      notifyRendererProjectsChanged();
      return { ok: true };
    } catch (err) {
      return { error: messageIn(err) };
    }
  });
}

/** The projects themselves: listed as a tree, made, changed, put in the Starred order. */
function registerProjects(ipcMain: IpcMainLike, ctx: ProjectsDeps): void {
  ipcMain.handle(
    'get-project-tree',
    ctx.guarded((showArchived: unknown) => {
      const { isCachePopulated, isSearchIndexPopulated, projects, sessionIndexer } = ctx;
      // Mirrors get-projects: while the first index fills the cache there is nothing to file, and the renderer
      // is told via projects-changed once it is done; then an empty cache is a new install's, still filed.
      if (!sessionIndexer.initialComplete && (!isCachePopulated() || !isSearchIndexPopulated())) return { projects: [] };
      return projects.buildProjectTree(!!showArchived);
    }),
  );
  ipcMain.handle(
    'create-project',
    ctx.guarded(async (spec: NonNullable<Parameters<Projects['createProject']>[0]> & { folders?: Array<{ path?: string }> }) => {
      const { LAST_ADDED_FOLDER_KEY, dbModule, projectFolderPaths, projects, setSetting, trustFolders } = ctx;
      const result = await projects.createProject(maybe(spec) || {});
      const id = result.project?.id;
      if (id) {
        const row = dbModule.getProject(id);
        trustFolders([row?.root, ...projectFolderPaths(id)]);
        const added = spec.folders?.at(-1)?.path;
        if (added) setSetting(LAST_ADDED_FOLDER_KEY, added);
      }
      return result;
    }),
  );
  ipcMain.handle(
    'update-project',
    ctx.guarded((id: string, patch: Parameters<Projects['updateProject']>[1]) => ctx.projects.updateProject(id, patch || {})),
  );
  // The Starred section in the order it was dragged into (pinned-order.js).
  ipcMain.handle(
    'set-starred-order',
    ctx.guarded((ids: unknown) => ctx.projects.setStarredOrder(ids)),
  );
}

/** A project's picture, its deletion and its attached folders. */
function registerProjectIconsAndFolders(ipcMain: IpcMainLike, ctx: ProjectsDeps): void {
  // A project's picture, shown in its square instead of the initials (project-icons.js).
  ipcMain.handle(
    'set-project-icon',
    ctx.guarded((id: string, png: unknown) => ctx.projects.setProjectIcon(id, png)),
  );
  ipcMain.handle(
    'get-project-icon',
    ctx.guarded((id: string) => ctx.projects.projectIcon(id)),
  );
  ipcMain.handle(
    'import-project-icon',
    ctx.guarded(async (id: string, name: string, base64: string) => {
      const { dbModule, projects, renderProjectIcon } = ctx;
      if (!dbModule.getProject(id)) return { error: 'Project not found' };
      const made = await renderProjectIcon(name, base64);
      return made.error ? { error: made.error } : projects.setProjectIcon(id, made.png);
    }),
  );
  ipcMain.handle(
    'delete-project',
    ctx.guarded((id: string) => ctx.projects.deleteProject(id)),
  );
  ipcMain.handle(
    'attach-project-folder',
    ctx.guarded(
      ctx.trustingNewFolders(async (id: string, spec: NonNullable<Parameters<Projects['attachFolder']>[1]>) => {
        const { LAST_ADDED_FOLDER_KEY, projects, setSetting } = ctx;
        // A page may send no spec, and what answers may be nothing.
        const result: { error?: unknown; [field: string]: unknown } | null | undefined = maybe(await projects.attachFolder(id, maybe(spec) || {}));
        if (!result?.error) setSetting(LAST_ADDED_FOLDER_KEY, spec.path);
        return result;
      }),
    ),
  );
  ipcMain.handle(
    'detach-project-folder',
    ctx.guarded((id: string, folderPath: string, opts: Parameters<Projects['detachFolder']>[2]) => ctx.projects.detachFolder(id, folderPath, opts || {})),
  );
}

/** A session's place in a project or track, and the tracks. */
function registerTracks(ipcMain: IpcMainLike, ctx: ProjectsDeps): void {
  ipcMain.handle(
    'set-session-assignment',
    ctx.guarded((sessionId: string, projectId: string | null | undefined, trackId: string | null | undefined) => assignSession(ctx, sessionId, projectId, trackId)),
  );
  ipcMain.handle(
    'create-track',
    ctx.guarded((projectId: string, spec: Parameters<Projects['createTrack']>[1]) => ctx.projects.createTrack(projectId, spec || {})),
  );
  ipcMain.handle(
    'update-track',
    ctx.guarded((id: string, patch: Parameters<Projects['updateTrack']>[1]) => ctx.projects.updateTrack(id, patch || {})),
  );
  ipcMain.handle(
    'delete-track',
    ctx.guarded((id: string, options: { archiveSessions?: unknown } = {}) => deleteTrack(ctx, id, options)),
  );
}

export function register(ipcMain: IpcMainLike, ctx: ProjectsDeps): void {
  const folderCheck = restingFolderCheck(ctx);
  registerPickers(ipcMain, ctx);
  registerAddRemove(ipcMain, ctx);
  registerProjects(ipcMain, ctx);
  registerProjectIconsAndFolders(ipcMain, ctx);
  registerTracks(ipcMain, ctx);
  ipcMain.handle(
    'get-projects-root',
    ctx.guarded(() => ctx.projects.projectsRoot()),
  );
  ipcMain.handle('get-projects', (_event: unknown, showArchived: unknown) => listProjects(ctx, folderCheck, showArchived));
}
