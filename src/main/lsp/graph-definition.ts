// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/graph-definition.js — Go to Definition through the code graph
// (codebase-memory-mcp, knowledge.js) where no language server answers: the
// symbols of the project folder with the name under the cursor, best first
// (the same file, then the same folder of files, then functions, methods,
// classes and types before the rest). Read-only tools only; a folder that is
// not in the graph says so, and is not indexed from here.

import path from 'path';
import { fieldOf, saidBy } from '../../common/unknown-values';
import { indexOfWord } from '../../common/whole-word';

/** A symbol of the code graph, as knowledge-model.js reads it. */
export interface GraphSymbol {
  qn: string;
  name: string;
  label: string | null;
  file: string | null;
  start: number | null;
  end: number | null;
}
interface KnowledgeModelApi {
  searchResults(result: unknown): { items: GraphSymbol[] };
  snippetModel(result: unknown): GraphSymbol;
}
const KnowledgeModel = require('../../../shared/src/knowledge-model') as KnowledgeModelApi;

export interface DefinitionLocation {
  file: string;
  line: number;
  name: string;
  label: string | null;
  qn: string;
  column?: number;
}
export type DefinitionResult = { locations: DefinitionLocation[] } | { error: string; message: string };
export interface GraphDefinitionDeps {
  folderOf: (filePath: string) => { projectId: string; folder: string } | null;
  query: (projectId: string, folder: string, tool: string, args: Record<string, unknown>) => Promise<unknown>;
  /** A file's text, or null when it cannot be read: the places are then on the name, not at the start of its line. */
  readText?: (filePath: string) => Promise<string | null>;
}

const MAX_RESULTS = 25;
const KIND_ORDER = ['Function', 'Method', 'Class', 'Interface', 'Type', 'Struct', 'Trait', 'Enum', 'Module', 'Variable', 'Constant'];
const SKIPPED_KINDS = new Set(['File', 'Folder', 'Project', 'Package', 'Route', 'Section']);

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The candidates in order: [{ file, line, name, label, qn }], `file` absolute. */
export function rankDefinitions(items: GraphSymbol[], { folder, filePath }: { folder: string; filePath: string }): DefinitionLocation[] {
  const here = path.relative(folder, filePath);
  const dir = path.dirname(here);
  const kind = (label: string | null): number => (label !== null && KIND_ORDER.includes(label) ? KIND_ORDER.indexOf(label) : KIND_ORDER.length);
  return items
    .filter((i): i is GraphSymbol & { file: string } => !!i.file && !SKIPPED_KINDS.has(i.label ?? ''))
    .map((i) => ({ ...i, rel: path.isAbsolute(i.file) ? path.relative(folder, i.file) : i.file }))
    .sort((a, b) => Number(b.rel === here) - Number(a.rel === here) || Number(path.dirname(b.rel) === dir) - Number(path.dirname(a.rel) === dir) || kind(a.label) - kind(b.label) || a.rel.localeCompare(b.rel))
    .map((i) => ({ file: path.join(folder, i.rel), line: i.start || 1, name: i.name, label: i.label, qn: i.qn }));
}

/** The places, each at the column of its name (1-based) and with the text of its line, where the file still has it there. */
export async function onNames<P extends { file: string; line: number; name: string }>(readText: GraphDefinitionDeps['readText'], places: P[]): Promise<(P & { column?: number; text?: string })[]> {
  if (!readText) return places;
  const files = [...new Set(places.map((p) => p.file))];
  const lines = new Map(await Promise.all(files.map(async (file) => [file, (await readText(file))?.split(/\r\n|\r|\n/)] as const)));
  return places.map((place) => {
    const text = lines.get(place.file)?.[place.line - 1] ?? '';
    const at = indexOfWord(text, place.name);
    return at < 0 ? place : { ...place, column: at + 1, text: text.trim().slice(0, 200) };
  });
}

/**
 * Where `word` is defined, for the file `filePath`: { locations } or
 * { error: 'outside-project' | 'no-symbol' | 'not-indexed' | 'not-found' | …, message }.
 */
export async function findDefinitionInGraph({ folderOf, query, readText }: GraphDefinitionDeps, filePath: string, word: unknown): Promise<DefinitionResult> {
  const place = folderOf(filePath);
  if (!place) return { error: 'outside-project', message: 'The file is not in a project' };
  const name = String(word || '').trim();
  if (!/^[\p{L}\p{N}_$]+$/u.test(name)) return { error: 'no-symbol', message: 'No name under the cursor' };
  let result: unknown;
  try {
    result = await query(place.projectId, place.folder, 'search_graph', { name_pattern: `^${escapeRegex(name)}$`, limit: MAX_RESULTS });
  } catch (err) {
    const code: unknown = fieldOf(err, 'code') || 'error';
    return { error: String(code), message: saidBy(err) };
  }
  const found = KnowledgeModel.searchResults(result).items;
  // The graph's search ignores case: the names written the same way, when there are any.
  const same = found.filter((i) => i.name === name);
  const items = same.length ? same : found;
  // Symbols the search found without their lines: ask for them.
  await Promise.all(
    items
      .filter((i) => i.qn && i.start == null)
      .slice(0, 5)
      .map(async (item) => {
        try {
          const snippet = KnowledgeModel.snippetModel(await query(place.projectId, place.folder, 'get_code_snippet', { qualified_name: item.qn, source_mode: 'outline', max_lines: 1 }));
          if (snippet.start != null) {
            item.start = snippet.start;
            item.file = item.file || snippet.file;
          }
        } catch {}
      }),
  );
  const locations = rankDefinitions(items, { folder: place.folder, filePath });
  if (!locations.length) return { error: 'not-found', message: `No definition of ${name} in the code graph` };
  return { locations: await onNames(readText, locations) };
}
