// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab (codebase-memory-mcp): a project's graph status and
// settings, queries, comparisons, prompts, indexing, cross-repo links, modules,
// ADRs and runtime traces, CBM's config and the app's settings for it, its
// binary (picked, downloaded, restarted) and the agents' install. knowledge.js
// checks every folder against the project and fills in the CBM project name
// itself. Moved from main.js unchanged, with knowledgeGuarded, knPath and
// knObject, which only these handlers used; register() is called where main.js
// registered the handlers, and main.js's state is read through `get` when a
// page asks.

import type { BrowserWindow } from 'electron';
import type { IpcMainLike, Method, Dialogs } from './handler-types';
import { fieldOf, isList, isObject, messageIn, textOr } from '../../common/unknown-values';
import { textOf } from '../knowledge-text';

export interface KnowledgeDeps {
  knowledge: Record<
    | 'adr'
    | 'binary'
    | 'compare'
    | 'deleteIndex'
    | 'deleteInnerGraph'
    | 'downloadBinary'
    | 'getConfig'
    | 'getSettings'
    | 'globalSettings'
    | 'index'
    | 'indexAll'
    | 'ingestTraces'
    | 'ingestTracesFile'
    | 'installAgents'
    | 'lens'
    | 'linkCrossRepo'
    | 'modules'
    | 'prompt'
    | 'query'
    | 'restart'
    | 'setConfig'
    | 'setGlobalSettings'
    | 'setSettings'
    | 'status',
    Method
  >;
  dialog: Pick<Dialogs, 'showOpenDialog'>;
  mainWindow: BrowserWindow | null;
  log: { error(...args: unknown[]): void };
}

// Like guarded(), and the error's code too ('not-indexed', 'cbm-missing', …) for the tab's states.
const guardedWith =
  (get: () => KnowledgeDeps) =>
  <A extends unknown[]>(fn: (...args: A) => unknown) =>
  async (_event: unknown, ...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      const { log } = get();
      if (!fieldOf(err, 'code')) log.error('[knowledge]', err);
      return { error: messageIn(err), code: fieldOf(err, 'code') || null };
    }
  };
type KnowledgeGuarded = ReturnType<typeof guardedWith>;
const knPath = (value: unknown) => textOr(value);
const knObject = (value: unknown): { [key: string]: unknown } => (isObject(value) && !isList(value) ? value : {});

export function register(ipcMain: IpcMainLike, get: () => KnowledgeDeps): void {
  const knowledgeGuarded = guardedWith(get);
  registerGraphReads(ipcMain, knowledgeGuarded, get);
  registerIndexing(ipcMain, knowledgeGuarded, get);
  registerTraces(ipcMain, knowledgeGuarded, get);
  registerCbm(ipcMain, knowledgeGuarded, get);
}

/** A project's graph status and settings, queries, comparisons and prompts. */
function registerGraphReads(ipcMain: IpcMainLike, knowledgeGuarded: KnowledgeGuarded, get: () => KnowledgeDeps): void {
  ipcMain.handle(
    'get-knowledge-status',
    knowledgeGuarded((id: unknown) => get().knowledge.status(id)),
  );
  ipcMain.handle(
    'get-knowledge-settings',
    knowledgeGuarded((id: unknown) => get().knowledge.getSettings(id)),
  );
  ipcMain.handle(
    'set-knowledge-settings',
    knowledgeGuarded((id: unknown, patch: unknown) => get().knowledge.setSettings(id, knObject(patch))),
  );
  ipcMain.handle(
    'knowledge-query',
    knowledgeGuarded((id: unknown, folder: unknown, tool: unknown, args: unknown) => get().knowledge.query(id, knPath(folder), textOr(tool), args)),
  );
  ipcMain.handle(
    'knowledge-compare',
    knowledgeGuarded((id: unknown, base: unknown, target: unknown, opts: unknown) => get().knowledge.compare(id, knPath(base), knPath(target), knObject(opts))),
  );
  ipcMain.handle(
    'knowledge-prompt',
    knowledgeGuarded((id: unknown, folder: unknown, name: unknown, args: unknown) => get().knowledge.prompt(id, knPath(folder), textOr(name), knObject(args))),
  );
}

/** Indexing, cross-repo links, modules and ADRs. */
function registerIndexing(ipcMain: IpcMainLike, knowledgeGuarded: KnowledgeGuarded, get: () => KnowledgeDeps): void {
  ipcMain.handle(
    'knowledge-index',
    knowledgeGuarded((id: unknown, folder: unknown, opts: unknown) => get().knowledge.index(id, knPath(folder), { mode: knObject(opts).mode })),
  );
  ipcMain.handle(
    'knowledge-index-all',
    knowledgeGuarded((id: unknown, opts: unknown) => get().knowledge.indexAll(id, { mode: knObject(opts).mode })),
  );
  ipcMain.handle(
    'knowledge-link-cross-repo',
    knowledgeGuarded((id: unknown) => get().knowledge.linkCrossRepo(id)),
  );
  ipcMain.handle(
    'knowledge-delete-index',
    knowledgeGuarded((id: unknown, folder: unknown) => get().knowledge.deleteIndex(id, knPath(folder))),
  );
  ipcMain.handle(
    'knowledge-modules',
    knowledgeGuarded((id: unknown, folder: unknown) => get().knowledge.modules(id, knPath(folder))),
  );
  ipcMain.handle(
    'knowledge-delete-inner-graph',
    knowledgeGuarded((id: unknown, folder: unknown, name: unknown) => get().knowledge.deleteInnerGraph(id, knPath(folder), textOr(name))),
  );
  ipcMain.handle(
    'knowledge-adr',
    knowledgeGuarded((id: unknown, folder: unknown, opts: unknown) => get().knowledge.adr(id, knPath(folder), knObject(opts))),
  );
}

/** Runtime traces, sent by the page or picked from a file. */
function registerTraces(ipcMain: IpcMainLike, knowledgeGuarded: KnowledgeGuarded, get: () => KnowledgeDeps): void {
  ipcMain.handle(
    'knowledge-ingest-traces',
    knowledgeGuarded((id: unknown, folder: unknown, opts: unknown) => get().knowledge.ingestTraces(id, knPath(folder), knObject(opts))),
  );
  // The traces file comes from this dialog, never as a path from the renderer.
  ipcMain.handle(
    'knowledge-import-traces-file',
    knowledgeGuarded(async (id: unknown, folder: unknown, label: unknown) => {
      const { dialog, mainWindow, knowledge } = get();
      const picked = await dialog.showOpenDialog(mainWindow, {
        title: 'Import runtime traces',
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
      return knowledge.ingestTracesFile(id, knPath(folder), picked.filePaths[0], label == null ? null : textOf(label));
    }),
  );
}

/** CBM's config and the app's settings for it, its binary and the agents' install. */
function registerCbm(ipcMain: IpcMainLike, knowledgeGuarded: KnowledgeGuarded, get: () => KnowledgeDeps): void {
  ipcMain.handle(
    'get-knowledge-config',
    knowledgeGuarded(() => get().knowledge.getConfig()),
  );
  ipcMain.handle(
    'set-knowledge-config',
    knowledgeGuarded((key: unknown, value: unknown) => get().knowledge.setConfig(textOr(key), value == null ? '' : textOf(value))),
  );
  ipcMain.handle(
    'get-knowledge-global',
    knowledgeGuarded(() => ({ ok: true, settings: get().knowledge.globalSettings() })),
  );
  ipcMain.handle(
    'set-knowledge-global',
    knowledgeGuarded((patch: unknown) => get().knowledge.setGlobalSettings(knObject(patch))),
  );
  ipcMain.handle(
    'knowledge-pick-binary',
    knowledgeGuarded(async () => {
      const { dialog, mainWindow, knowledge } = get();
      const picked = await dialog.showOpenDialog(mainWindow, { title: 'Choose codebase-memory-mcp', properties: ['openFile', 'showHiddenFiles'] });
      if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
      return knowledge.setGlobalSettings({ binaryPath: picked.filePaths[0] });
    }),
  );
  ipcMain.handle(
    'knowledge-lens',
    knowledgeGuarded((id: unknown, folder: unknown, workspace: unknown) => get().knowledge.lens(id, knPath(folder), textOr(workspace))),
  );
  ipcMain.handle(
    'knowledge-download-binary',
    knowledgeGuarded(() => get().knowledge.downloadBinary()),
  );
  ipcMain.handle(
    'knowledge-restart',
    knowledgeGuarded(() => get().knowledge.restart()),
  );
  ipcMain.handle(
    'get-knowledge-binary',
    knowledgeGuarded(() => get().knowledge.binary()),
  );
  ipcMain.handle(
    'knowledge-install-agents',
    knowledgeGuarded((opts: unknown) => get().knowledge.installAgents({ dryRun: knObject(opts).dryRun !== false })),
  );
}
