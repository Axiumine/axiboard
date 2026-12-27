// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor asks the code graph to go from one symbol to another: its
// definition, its usages, what implements it and what it implements, and how
// many symbols use each symbol of a file (lsp/graph-definition.ts,
// lsp/graph-navigation.ts). Registered by ipc/lsp.ts.

import fs from 'fs';
import type { IpcMainLike, Wrappers } from './handler-types';
import type { LspDeps } from './lsp';
import type { GraphNavigationDeps, SymbolAt } from '../lsp/graph-navigation';
import { countUsagesInGraph, findRelativesInGraph, findUsagesInGraph } from '../lsp/graph-navigation';
import { isRecord } from '../../common/unknown-values';

/** A larger file is generated or data: its lines are not looked at. */
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** A file's text, or null when it cannot be read or is too large. */
export async function readSourceText(filePath: string): Promise<string | null> {
  try {
    const { size } = await fs.promises.stat(filePath);
    return size > MAX_TEXT_BYTES ? null : await fs.promises.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

function symbolAt(at: unknown): SymbolAt {
  const { word, line } = isRecord(at) ? at : {};
  return { word: typeof word === 'string' ? word : '', line: Number(line) || 0 };
}

export function registerNavigation(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => Pick<LspDeps, 'lspProjects' | 'knowledge' | 'findDefinitionInGraph'>): void {
  const context = (): GraphNavigationDeps => ({
    folderOf: (f) => get().lspProjects.folderOf(f),
    query: (projectId, folder, tool, args) => Promise.resolve(get().knowledge.query(projectId, folder, tool, args)),
    readText: readSourceText,
  });
  // Go to Definition through the code graph where no language server answers.
  ipcMain.handle(
    'editor-find-definition',
    guarded((filePath: unknown, word: unknown) =>
      get().findDefinitionInGraph(
        {
          folderOf: (f) => get().lspProjects.folderOf(f),
          query: (projectId, folder, tool, args) => get().knowledge.query(projectId, folder, tool, args),
          readText: readSourceText,
        },
        filePath,
        word,
      ),
    ),
  );
  ipcMain.handle(
    'editor-find-usages',
    guarded((filePath: unknown, at: unknown) => findUsagesInGraph(context(), String(filePath), symbolAt(at))),
  );
  ipcMain.handle(
    'editor-find-relatives',
    guarded((filePath: unknown, at: unknown, relation: unknown) => findRelativesInGraph(context(), String(filePath), symbolAt(at), relation === 'supers' ? 'supers' : 'implementations')),
  );
  ipcMain.handle(
    'editor-usage-counts',
    guarded((filePath: unknown) => countUsagesInGraph(context(), String(filePath))),
  );
}
