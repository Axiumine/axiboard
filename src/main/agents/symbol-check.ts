// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a symbol is in the code graphs of a project. "No" is said only when every repository among its folders has a
// graph and each one answered that it has none; anything else is "cannot tell".

import { fieldsOf, isList } from '../../common/unknown-values';
import { isGitFolder } from './repository-key';

export interface SymbolDeps {
  /** The folders of a project that can have a graph. */
  folders(projectId: string): readonly string[];
  /** search_graph in one folder; throws `code: 'not-indexed'` for a folder with no graph. */
  search(projectId: string, folder: string, args: Record<string, unknown>): Promise<unknown>;
}

/** How many symbols an answer of search_graph has, or null for an answer of another shape. */
function countOf(answer: unknown): number | null {
  const { total, rows, results } = fieldsOf(answer);
  if (typeof total === 'number') return total;
  const list = rows ?? results;
  return isList(list) ? list.length : null;
}

/** What one folder says; 'none' for a folder that does not count: notes with no graph have no code to miss. */
async function inFolder(deps: SymbolDeps, projectId: string, folder: string, name: string): Promise<'yes' | 'no' | 'unsure' | 'none'> {
  try {
    const count = countOf(await deps.search(projectId, folder, { name_pattern: `^${name.replace(/\$/g, '\\$')}$`, limit: 1 }));
    if (count === null) return 'unsure';
    return count > 0 ? 'yes' : 'no';
  } catch (err) {
    return fieldsOf(err).code === 'not-indexed' && !isGitFolder(folder) ? 'none' : 'unsure';
  }
}

export async function hasSymbol(deps: SymbolDeps, projectId: string, name: string): Promise<boolean | null> {
  const found = new Set<string>();
  for (const folder of deps.folders(projectId)) {
    const answer = await inFolder(deps, projectId, folder, name);
    if (answer === 'yes') return true;
    found.add(answer);
  }
  return found.has('no') && !found.has('unsure') ? false : null;
}
