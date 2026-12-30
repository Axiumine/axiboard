// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands catalog: the CLIs it covers, and a session's catalog (its CLI's
// slash commands and their docs, the newer docs arriving later with
// command-catalog-updated). Moved from main.js unchanged; register() is called
// where main.js registered the handlers, and main.js's state is read through
// `get` when a page asks.

import type { IpcMainLike } from './handler-types';
import { skillUsageOf } from '../skill-usage';
import type { CatalogEntry, SessionContext } from '../command-catalog';

interface CommandCatalogOptions {
  cli?: unknown;
  runtime?: unknown;
}

export interface CommandsDeps {
  commandCatalog: {
    clis: () => string[];
    forSession: (context: SessionContext, options: { cli?: string | undefined }) => { cli: string } | null | undefined;
    ownEntries: (context: SessionContext) => CatalogEntry[];
  };
  harnessEnabled: (id: string) => boolean;
  getSetting: (key: 'global') => { skillUsage?: boolean } | null | undefined;
  commandCatalogContext: (sessionId: string, hint: string | null) => SessionContext;
  commandDocs: { maybeRefresh: (cli: string) => Promise<unknown> };
}

/** What register was given, for the devices' call below. */
let registered: () => CommandsDeps;

function readSkillUsage(sessionId: unknown, runtime: unknown): ReturnType<typeof skillUsageOf> {
  const { commandCatalog, commandCatalogContext, getSetting } = registered();
  if (typeof sessionId !== 'string' || !sessionId) return null;
  const context = commandCatalogContext(sessionId, typeof runtime === 'string' ? runtime : null);
  return skillUsageOf(context, { getSetting, ownEntries: commandCatalog.ownEntries });
}

/** The use of the skills for a paired device: the counts only, the files' paths stay on this computer. */
export function skillUsageForDevice(sessionId: unknown, runtime: unknown): Record<string, { used?: { count: number; lastUsedAt?: number } }> | null {
  const usage = readSkillUsage(sessionId, runtime);
  return usage && Object.fromEntries(Object.entries(usage).map(([id, { used }]) => [id, used ? { used } : {}]));
}

export function register(ipcMain: IpcMainLike, get: () => CommandsDeps): void {
  ipcMain.handle('get-command-catalog-clis', () => get().commandCatalog.clis().filter(get().harnessEnabled));
  ipcMain.handle('get-command-catalog', (_event: unknown, sessionId: unknown, options: CommandCatalogOptions | null | undefined) => {
    const { commandCatalog, commandCatalogContext, commandDocs } = get();
    if (typeof sessionId !== 'string' || !sessionId) return null;
    const cli = options && typeof options.cli === 'string' ? options.cli : undefined;
    const hint = options && typeof options.runtime === 'string' ? options.runtime : null;
    const catalog = commandCatalog.forSession(commandCatalogContext(sessionId, hint), { cli });
    // Newer docs arrive later, with command-catalog-updated.
    if (catalog) commandDocs.maybeRefresh(catalog.cli).catch(() => {});
    return catalog;
  });
  // Its own call, and not part of the catalog: the file paths stay on this computer.
  registered = get;
  ipcMain.handle('get-skill-usage', (_event: unknown, sessionId: unknown, runtime: unknown) => readSkillUsage(sessionId, runtime));
}
