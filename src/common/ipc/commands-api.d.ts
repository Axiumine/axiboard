// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { InstallerFields } from '../installers/model';
import type { InstallerSettings } from '../installers/prompt';
import type { InstallersState } from '../installers/state';

/** How often a skill was used; `lastUsedAt` in milliseconds. */
export interface SkillUse {
  count: number;
  lastUsedAt?: number;
}

/** By entry id of the catalog: the file of a skill or command, and its use (absent: not tracked). */
export type SkillUsageMap = Record<string, { file?: string; used?: SkillUse }>;

/** The part of window.api for the Commands palette: the catalog of a session's CLI, and the installers (types.ts has the rest). */
export interface CommandsApi {
  getCommandCatalogClis(): Promise<string[] | null>;
  getCommandCatalog(sessionId?: unknown, options?: unknown): Promise<unknown>;
  /** Null when "Show skill usage" is off. */
  getSkillUsage(sessionId?: unknown, runtime?: unknown): Promise<SkillUsageMap | null>;
  onCommandCatalogUpdated(callback: (info: { cli?: string } | null) => void): () => void;
  getInstallers(): Promise<InstallersState>;
  saveInstaller(id: string | null, fields: InstallerFields): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  deleteInstaller(id: string): Promise<{ ok: boolean }>;
  restoreDefaultInstallers(): Promise<{ ok: boolean }>;
  setInstallerSettings(changes: Partial<InstallerSettings>): Promise<{ ok: true; settings: InstallerSettings } | { ok: false; error: string }>;
  importInstallers(): Promise<{ canceled: true } | { ok: true; added: number; duplicates: number; invalid: number } | { ok: false; error: string }>;
  exportInstallers(): Promise<{ canceled: true } | { ok: true; count: number } | { ok: false; error: string }>;
  runInstaller(id: string, from: { sessionId: string; cli: string }): Promise<{ ok: true } | { ok: false; error: string }>;
  cancelInstaller(id: string): Promise<{ ok: boolean }>;
  onInstallersChanged(callback: (state: InstallersState) => void): () => void;
}
