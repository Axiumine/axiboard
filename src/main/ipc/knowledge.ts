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

import type { BrowserWindow, Dialog } from 'electron';
import type { IpcMainLike } from './handler-types';

type Method = (...args: unknown[]) => unknown;

export interface KnowledgeDeps {
  knowledge: Record<
    | 'adr' | 'binary' | 'compare' | 'deleteIndex' | 'deleteInnerGraph' | 'downloadBinary'
    | 'getConfig' | 'getSettings' | 'globalSettings' | 'index' | 'indexAll' | 'ingestTraces'
    | 'ingestTracesFile' | 'installAgents' | 'lens' | 'linkCrossRepo' | 'modules' | 'prompt'
    | 'query' | 'restart' | 'setConfig' | 'setGlobalSettings' | 'setSettings' | 'status',
    Method
  >;
  dialog: Pick<Dialog, 'showOpenDialog'>;
  mainWindow: BrowserWindow;
  log: { error(...args: unknown[]): void };
}

export function register(ipcMain: IpcMainLike, get: () => KnowledgeDeps): void {
  // Like guarded(), and the error's code too ('not-indexed', 'cbm-missing', …) for the tab's states.
  function knowledgeGuarded<A extends unknown[]>(fn: (...args: A) => unknown) {
    return async (_event: unknown, ...args: A) => {
      try { return await fn(...args); } catch (err) {
        const { log } = get();
        if (!(err as { code?: string }).code) log.error('[knowledge]', err);
        return { error: (err as Error).message, code: (err as { code?: string }).code || null };
      }
    };
  }
  const knPath = (value: unknown) => String(value || '');
  const knObject = (value: unknown): { [key: string]: unknown } => (value && typeof value === 'object' && !Array.isArray(value) ? value as { [key: string]: unknown } : {});
  ipcMain.handle('get-knowledge-status', knowledgeGuarded((id: unknown) => get().knowledge.status(id)));
  ipcMain.handle('get-knowledge-settings', knowledgeGuarded((id: unknown) => get().knowledge.getSettings(id)));
  ipcMain.handle('set-knowledge-settings', knowledgeGuarded((id: unknown, patch: unknown) => get().knowledge.setSettings(id, knObject(patch))));
  ipcMain.handle('knowledge-query', knowledgeGuarded((id: unknown, folder: unknown, tool: unknown, args: unknown) => get().knowledge.query(id, knPath(folder), String(tool || ''), args)));
  ipcMain.handle('knowledge-compare', knowledgeGuarded((id: unknown, base: unknown, target: unknown, opts: unknown) => get().knowledge.compare(id, knPath(base), knPath(target), knObject(opts))));
  ipcMain.handle('knowledge-prompt', knowledgeGuarded((id: unknown, folder: unknown, name: unknown, args: unknown) => get().knowledge.prompt(id, knPath(folder), String(name || ''), knObject(args))));
  ipcMain.handle('knowledge-index', knowledgeGuarded((id: unknown, folder: unknown, opts: unknown) => get().knowledge.index(id, knPath(folder), { mode: knObject(opts).mode })));
  ipcMain.handle('knowledge-index-all', knowledgeGuarded((id: unknown, opts: unknown) => get().knowledge.indexAll(id, { mode: knObject(opts).mode })));
  ipcMain.handle('knowledge-link-cross-repo', knowledgeGuarded((id: unknown) => get().knowledge.linkCrossRepo(id)));
  ipcMain.handle('knowledge-delete-index', knowledgeGuarded((id: unknown, folder: unknown) => get().knowledge.deleteIndex(id, knPath(folder))));
  ipcMain.handle('knowledge-modules', knowledgeGuarded((id: unknown, folder: unknown) => get().knowledge.modules(id, knPath(folder))));
  ipcMain.handle('knowledge-delete-inner-graph', knowledgeGuarded((id: unknown, folder: unknown, name: unknown) => get().knowledge.deleteInnerGraph(id, knPath(folder), String(name || ''))));
  ipcMain.handle('knowledge-adr', knowledgeGuarded((id: unknown, folder: unknown, opts: unknown) => get().knowledge.adr(id, knPath(folder), knObject(opts))));
  ipcMain.handle('knowledge-ingest-traces', knowledgeGuarded((id: unknown, folder: unknown, opts: unknown) => get().knowledge.ingestTraces(id, knPath(folder), knObject(opts))));
  // The traces file comes from this dialog, never as a path from the renderer.
  ipcMain.handle('knowledge-import-traces-file', knowledgeGuarded(async (id: unknown, folder: unknown, label: unknown) => {
    const { dialog, mainWindow, knowledge } = get();
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Import runtime traces',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
    return knowledge.ingestTracesFile(id, knPath(folder), picked.filePaths[0], label == null ? null : String(label));
  }));
  ipcMain.handle('get-knowledge-config', knowledgeGuarded(() => get().knowledge.getConfig()));
  ipcMain.handle('set-knowledge-config', knowledgeGuarded((key: unknown, value: unknown) => get().knowledge.setConfig(String(key || ''), value == null ? '' : String(value))));
  ipcMain.handle('get-knowledge-global', knowledgeGuarded(() => ({ ok: true, settings: get().knowledge.globalSettings() })));
  ipcMain.handle('set-knowledge-global', knowledgeGuarded((patch: unknown) => get().knowledge.setGlobalSettings(knObject(patch))));
  ipcMain.handle('knowledge-pick-binary', knowledgeGuarded(async () => {
    const { dialog, mainWindow, knowledge } = get();
    const picked = await dialog.showOpenDialog(mainWindow, { title: 'Choose codebase-memory-mcp', properties: ['openFile', 'showHiddenFiles'] });
    if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
    return knowledge.setGlobalSettings({ binaryPath: picked.filePaths[0] });
  }));
  ipcMain.handle('knowledge-lens', knowledgeGuarded((id: unknown, folder: unknown, workspace: unknown) => get().knowledge.lens(id, knPath(folder), String(workspace || ''))));
  ipcMain.handle('knowledge-download-binary', knowledgeGuarded(() => get().knowledge.downloadBinary()));
  ipcMain.handle('knowledge-restart', knowledgeGuarded(() => get().knowledge.restart()));
  ipcMain.handle('get-knowledge-binary', knowledgeGuarded(() => get().knowledge.binary()));
  ipcMain.handle('knowledge-install-agents', knowledgeGuarded((opts: unknown) => get().knowledge.installAgents({ dryRun: knObject(opts).dryRun !== false })));
}
