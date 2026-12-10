// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands catalog: the CLIs it covers, and a session's catalog (its CLI's
// slash commands and their docs, the newer docs arriving later with
// command-catalog-updated). Moved from main.js unchanged; register() is called
// where main.js registered the handlers, and main.js's state is read through
// `get` when a page asks.

import type { IpcMainLike } from './handler-types';

interface CommandCatalogOptions {
  cli?: unknown;
  runtime?: unknown;
}

export interface CommandsDeps {
  commandCatalog: {
    clis(): string[];
    forSession(context: unknown, options: { cli?: string }): { cli: string } | null | undefined;
  };
  harnessEnabled(id: string): boolean;
  commandCatalogContext(sessionId: string, hint: string | null): unknown;
  commandDocs: { maybeRefresh(cli: string): Promise<unknown> };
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
}
