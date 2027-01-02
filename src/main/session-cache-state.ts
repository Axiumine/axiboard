// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the session cache (session-cache.ts) share: their types, and what init() and that module give them.

import type Database from 'better-sqlite3';
import type { Worker } from 'worker_threads';
import type { OtherCli } from '../../shared/src/other-cli';
import { emit } from './broadcast';

// What the cache uses of the harness registry, spelled out: the registry is
// plain JavaScript and its inferred types are a union of every harness.
export interface SessionRow {
  sessionId: string;
  folder: string;
  summary: string;
  created: string;
  /** Every CLI's reader gives it. */
  textContent: string;
  customTitle?: string | null;
  aiTitle?: string | null;
  sessionFile?: string;
  fileMtime?: string | null;
  projectPath?: string;
}

export interface SessionStamp {
  sessionId: string;
  locator: string;
  stamp: string | number | null;
  size?: number;
}

export interface Harness {
  id: string;
  folderPrefix?: string | null;
  groupsByProject?: boolean;
  available(): boolean;
  folderPath(key: string): string;
  listFolders(): string[];
  folderExists?(folder: string): boolean;
  folderStamp?(folder: string): number;
  listSessionStamps?(folder: string): SessionStamp[];
  listTranscripts(folderPath: string): string[];
  sessionIdFromPath(filePath: string): string | null;
  sessionStamp?(session: SessionRow): string | null;
  deriveProjectPath(folderPath: string, folder: string): string | null;
  readSessionFile(file: string, folder: string, projectPath: string | null, prev?: unknown): SessionRow | null;
  readSessionTitles?(): Map<string, string> | null;
}

export type TitleSource = Pick<Harness, 'id' | 'readSessionTitles'>;

export interface HarnessRegistry {
  getHarness: (harnessId?: string) => Harness;
  DEFAULT_HARNESS: string;
  harnessForFolder: (folder: string) => Harness;
  availableHarnesses: () => Harness[];
}

export interface CachedRow {
  sessionId: string;
  /** A file's ISO mtime, or a database's stamp. */
  fileMtime?: string | number;
  indexedBytes?: number | null;
  runtime?: string | null;
  aiTitle?: string | null;
  summary: string;
  firstPrompt: string;
  created: string;
  modified: string;
  messageCount: number;
  projectPath?: string | null;
  slug?: string | null;
}

export interface SessionMeta {
  name?: string | null;
  starred?: number;
  starTint?: string | null;
  pinRank?: number | null;
  archived?: number;
  projectId?: string | null;
  trackId?: string | null;
  formerTrackName?: string | null;
  scheduleId?: string | null;
  scheduledAt?: string | number | null;
  launchedBy?: string | null;
  squadName?: string | null;
}

export interface FolderMeta {
  projectPath?: string | null;
  indexMtimeMs?: number;
}

export interface SearchEntry {
  id: string;
  type: string;
  folder: string;
  title: string;
  body?: string;
}

export interface GlobalSettings {
  hiddenProjects?: string[];
  hiddenProjectTimestamps?: Record<string, unknown>;
  disabledHarnesses?: string[];
}

export interface ActiveSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  projectPath?: string;
  _openedAt: number;
  _cliTitle?: string | null;
  realSessionId?: string;
  runtime?: string;
  projectId?: string | null;
  trackId?: string | null;
  formerTrackName?: string | null;
}

export interface SessionCacheDb {
  /** The open database, for the agent of each session (agents/links.ts). */
  database?: Database.Database;
  withImmediateTransaction?: <T>(fn: () => T) => T;
  deleteCachedFolder(folder: string): void;
  getCachedByFolder(folder: string): CachedRow[];
  getCachedSession(sessionId: string): unknown;
  upsertCachedSessions(sessions: SessionRow[]): void;
  deleteCachedSession(sessionId: string): void;
  deleteSearchFolder(folder: string): void;
  deleteSearchSession(sessionId: string): void;
  upsertSearchEntries(entries: SearchEntry[]): void;
  setFolderMeta(folder: string, projectPath: string | null, indexMtimeMs: number): void;
  getAllFolderMeta(): Map<string, FolderMeta>;
  getAllMeta(): Map<string, SessionMeta>;
  getAllCached(): CachedRow[];
  getSetting: (key: string) => unknown;
  setSetting(key: string, value: unknown): void;
  getMeta: (sessionId: string) => SessionMeta | null | undefined;
  setName(sessionId: string, name: string): void;
  updateCachedAiTitle?(sessionId: string, title: string | null, harnessId: string): number;
  updateSearchTitle?(id: string, type: string, text: string): void;
}

export interface Indexer {
  titles(harnessId: string): unknown;
  folder(folder: string): unknown;
  reconcile(): unknown;
  populate(): unknown;
}

export interface SessionCacheLog {
  info(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface SessionCacheContext {
  PROJECTS_DIR: string;
  /** Every account's projects folder, PROJECTS_DIR first (claude-accounts.ts); only that one when left out. */
  claudeRoots?: () => string[];
  activeSessions: Map<string, ActiveSession>;
  log: SessionCacheLog;
  db: SessionCacheDb;
  indexer?: Indexer | null;
  inlineReadLimitBytes?: number;
  getMainWindow?: () => unknown;
}

export interface FolderPlan {
  folder: string;
  harnessId: string;
  folderProject: string | null;
  indexMtimeMs: number;
  toRead: { filePath: string; sessionId: string; size: number }[];
  removedIds: string[];
}

/** What init() was given, as the parts read it. */
export interface CacheState {
  projectsDir: string;
  claudeRoots: () => string[];
  activeSessions: Map<string, ActiveSession>;
  log: SessionCacheLog;
  db: SessionCacheDb;
  indexer: Indexer | null;
  inlineReadLimitBytes: number;
}

type StartWorker = (name: string, workerData: unknown) => Worker;

export let cache: CacheState;
export let harnesses: HarnessRegistry;
export let startWorker: StartWorker;

export function setCache(next: CacheState): void {
  cache = next;
}

/** What session-cache.ts requires as it loads: the harnesses, and how a worker starts. */
export function setRuntime(registry: HarnessRegistry, start: StartWorker): void {
  harnesses = registry;
  startWorker = start;
}

export const globalSettings = (): GlobalSettings => cache.db.getSetting('global') || {};

/**
 * Which harnesses the user has switched off in settings.
 *
 * A disabled harness is not scanned and its sessions are not listed, but its
 * cached rows stay in the database — so switching it back on is an incremental
 * reconcile, not a full re-index.
 */
export function disabledHarnessIds(): Set<string> {
  return new Set(globalSettings().disabledHarnesses || []);
}

/**
 * Tell the renderer the project data moved. `reason` is 'sessions' when only
 * the session list did — a transcript write, a title, a folder rescan. That
 * fires several times a minute while a session runs, and the project page
 * patches itself instead of rebuilding. Anything else defaults to 'project'.
 */
export function notifyRendererProjectsChanged(reason: string = 'project'): void {
  emit('projects-changed', reason === 'sessions' ? 'sessions' : 'project');
}

export function sendStatus(text: string, type?: string): void {
  if (text) cache.log.info(`[status] (${type || 'info'}) ${text}`);
  emit('status-update', text, type || 'info');
}
