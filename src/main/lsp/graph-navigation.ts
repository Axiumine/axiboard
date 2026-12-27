// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor asks the code graph (codebase-memory-mcp, knowledge.ts) besides
// a definition (graph-definition.ts): where a symbol is used, what implements or
// extends it, what it implements, and how many symbols use each symbol of a file.
//
// The graph knows which symbol uses which, not every line where: the lines are
// read from the files, in the lines of the symbol that uses it, so an answer
// never names a line that does not hold the name. Read-only queries only.

import path from 'path';
import { queryTable } from '../../../shared/src/knowledge-model';
import { fieldOf, saidBy } from '../../common/unknown-values';
import { indexOfWord } from '../../common/whole-word';
import { onNames } from './graph-definition';
import type { GraphDefinitionDeps } from './graph-definition';

export interface GraphNavigationDeps extends GraphDefinitionDeps {
  /** A file's text, or null when it cannot be read (gone, or too large). */
  readText: (filePath: string) => Promise<string | null>;
}
/** The name asked about, and the 1-based line it is on. */
export interface SymbolAt {
  word: string;
  line: number;
}
export interface SymbolPlace {
  file: string;
  line: number;
  column: number;
  name: string;
  label: string;
  text: string;
}
export interface SymbolCount {
  name: string;
  line: number;
  users: number;
  implementers: number;
}
type Refusal = { error: string; message: string };
export type PlacesResult = { locations: SymbolPlace[]; more: boolean } | Refusal;
export type CountsResult = { symbols: SymbolCount[] } | Refusal;
export type Relation = 'implementations' | 'supers';

/** A symbol at one end of an edge, as the queries here return it. */
interface GraphEnd {
  name: string;
  label: string;
  file: string;
  start: number;
  end: number;
}
interface GraphEdge {
  from: GraphEnd;
  to: GraphEnd;
  line: number;
}
interface Place {
  projectId: string;
  folder: string;
}

const USES = 'CALLS|USAGE|CALL_REFERENCE';
const EXTENDS = 'INHERITS|IMPLEMENTS|OVERRIDE';
const COUNTED_KINDS = new Set(['Function', 'Method', 'Class', 'Interface', 'Type', 'Struct', 'Trait', 'Enum']);
const WHOLE_FILE_KINDS = new Set(['Module', 'File']);
const MAX_EDGES = 500;
const MAX_COUNTS = 1000;
const MAX_FILES = 200;
const NAME = /^[\p{L}\p{N}_$]+$/u;
const EDGE_COLUMNS = 'a.name, a.label, a.file_path, a.start_line, a.end_line, b.name, b.label, b.file_path, b.start_line, b.end_line';

const toNumber = (value: unknown): number => Number(value) || 0;
const toText = (value: unknown): string => (typeof value === 'string' ? value : '');
const refusal = (err: unknown): Refusal => ({ error: toText(fieldOf(err, 'code')) || 'error', message: saidBy(err) });

function readEnd(cells: unknown[], at: number): GraphEnd {
  return { name: toText(cells[at]), label: toText(cells[at + 1]), file: toText(cells[at + 2]), start: toNumber(cells[at + 3]), end: toNumber(cells[at + 4]) };
}

/** The edges of the kinds `types` that `where` keeps; `more` when the graph has others. */
async function edgesOf(deps: GraphDefinitionDeps, place: Place, types: string, where: string): Promise<{ edges: GraphEdge[]; more: boolean }> {
  const query = `MATCH (a)-[r:${types}]->(b) WHERE ${where} RETURN ${EDGE_COLUMNS}, r.line`;
  const table = queryTable(await deps.query(place.projectId, place.folder, 'query_graph', { query, max_rows: MAX_EDGES }));
  const edges = table.rows.map((cells) => ({ from: readEnd(cells, 0), to: readEnd(cells, 5), line: toNumber(cells[10]) }));
  return { edges: edges.filter((e) => e.from.file && e.to.file), more: table.hasMore };
}

/**
 * The edges of the one symbol meant, when several have the name: the one declared
 * where the cursor is, else the one used around the cursor, else the ones used in
 * the file, else all. `near` is the end that can be at the cursor as a declaration.
 */
function meantEdges(edges: GraphEdge[], near: 'from' | 'to', rel: string, line: number): GraphEdge[] {
  const keyOf = (e: GraphEdge): string => `${e[near].file}:${e[near].start}`;
  const sameAs = (found: GraphEdge[]): GraphEdge[] => {
    const keys = new Set(found.map(keyOf));
    return edges.filter((e) => keys.has(keyOf(e)));
  };
  const tests: ((e: GraphEdge) => boolean)[] = [(e) => e[near].file === rel && e[near].start === line, (e) => e.from.file === rel && !WHOLE_FILE_KINDS.has(e.from.label) && e.from.start <= line && line <= e.from.end, (e) => e.from.file === rel || e[near].file === rel];
  for (const matches of tests) {
    const found = edges.filter(matches);
    if (found.length) return sameAs(found);
  }
  return edges;
}

/** The lines of `lines` where the symbol `from` names `word`; the graph's own line when none does (a renamed import). */
function usedLines(lines: string[], from: GraphEnd, line: number, word: string): number[] {
  const whole = WHOLE_FILE_KINDS.has(from.label);
  const first = whole ? 1 : Math.max(1, from.start);
  const own = lines.slice(first - 1, whole ? lines.length : from.end);
  const found = own.flatMap((text, i) => (indexOfWord(text, word) >= 0 ? [first + i] : []));
  return found.length ? found : [line || from.start || 1];
}

/** The places in one file of the edges that start there, each line once. */
function placesInFile(text: string | null, file: string, edges: GraphEdge[], word: string): SymbolPlace[] {
  const lines = text === null ? [] : text.split(/\r\n|\r|\n/);
  const byLine = new Map<number, SymbolPlace>();
  for (const { from, line } of edges) {
    for (const n of usedLines(lines, from, line, word)) {
      // The innermost symbol names the line: a function before the module around it.
      const whole = WHOLE_FILE_KINDS.has(from.label);
      if (whole && byLine.has(n)) continue;
      const content = lines[n - 1] ?? '';
      byLine.set(n, { file, line: n, column: Math.max(0, indexOfWord(content, word)) + 1, name: whole ? '' : from.name, label: from.label, text: content.trim().slice(0, 200) });
    }
  }
  return [...byLine.values()].sort((a, b) => a.line - b.line);
}

/** The files of the edges, the one asked from first, then by path. */
function byFile(edges: GraphEdge[], rel: string): [string, GraphEdge[]][] {
  const files = new Map<string, GraphEdge[]>();
  for (const edge of edges) files.set(edge.from.file, [...(files.get(edge.from.file) ?? []), edge]);
  return [...files].sort(([a], [b]) => Number(b === rel) - Number(a === rel) || a.localeCompare(b));
}

/** A path of the graph under the folder, or null for one that leaves it. */
function inFolder(folder: string, rel: string): string | null {
  const root = folder.endsWith(path.sep) ? folder : folder + path.sep;
  const full = path.resolve(root, rel);
  return full.startsWith(root) ? full : null;
}

const relativeTo = (folder: string, filePath: string): string => path.relative(folder, filePath).split(path.sep).join('/');

/** Runs `ask` for the folder of the file and the name, or says why it cannot. */
async function forSymbol(deps: GraphDefinitionDeps, filePath: string, at: SymbolAt, ask: (place: Place, rel: string) => Promise<PlacesResult>): Promise<PlacesResult> {
  const place = deps.folderOf(filePath);
  if (!place) return { error: 'outside-project', message: 'The file is not in a project' };
  if (!NAME.test(at.word)) return { error: 'no-symbol', message: 'No name under the cursor' };
  try {
    return await ask(place, relativeTo(place.folder, filePath));
  } catch (err) {
    return refusal(err);
  }
}

/** Where the symbol at the cursor is used: every line that names it, in the symbols the graph says use it. */
export function findUsagesInGraph(deps: GraphNavigationDeps, filePath: string, at: SymbolAt): Promise<PlacesResult> {
  return forSymbol(deps, filePath, at, async (place, rel) => {
    const { edges, more } = await edgesOf(deps, place, USES, `b.name = '${at.word}'`);
    const meant = meantEdges(edges, 'to', rel, at.line);
    const declared = new Set(meant.map((e) => `${e.to.file}:${e.to.start}`));
    const files = byFile(meant, rel);
    const found = await Promise.all(
      files.slice(0, MAX_FILES).map(async ([file, own]) => {
        const full = inFolder(place.folder, file);
        if (!full) return [];
        return placesInFile(await deps.readText(full), full, own, at.word).filter((p) => !declared.has(`${file}:${p.line}`));
      }),
    );
    const locations = found.flat();
    if (!locations.length) return { error: 'not-found', message: `No usages of ${at.word} in the code graph` };
    return { locations, more: more || files.length > MAX_FILES };
  });
}

/** What implements or extends the symbol at the cursor ('implementations'), or what it implements or extends ('supers'). */
export function findRelativesInGraph(deps: GraphDefinitionDeps, filePath: string, at: SymbolAt, relation: Relation): Promise<PlacesResult> {
  const none = relation === 'supers' ? `${at.word} implements nothing in the code graph` : `No implementation of ${at.word} in the code graph`;
  return forSymbol(deps, filePath, at, async (place, rel) => {
    const [near, far, own] = relation === 'supers' ? (['from', 'to', 'a'] as const) : (['to', 'from', 'b'] as const);
    const { edges, more } = await edgesOf(deps, place, EXTENDS, `${own}.name = '${at.word}'`);
    const places = new Map<string, SymbolPlace>();
    for (const edge of meantEdges(edges, near, rel, at.line)) {
      const end = edge[far];
      const file = inFolder(place.folder, end.file);
      if (file) places.set(`${file}:${end.start}`, { file, line: end.start || 1, column: 1, name: end.name, label: end.label, text: '' });
    }
    const locations = [...places.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
    if (!locations.length) return { error: 'not-found', message: none };
    return { locations: await onNames(deps.readText, locations), more };
  });
}

/** How many symbols use, and implement, each function, class and type of the file. */
export async function countUsagesInGraph(deps: GraphDefinitionDeps, filePath: string): Promise<CountsResult> {
  const place = deps.folderOf(filePath);
  if (!place) return { error: 'outside-project', message: 'The file is not in a project' };
  const rel = relativeTo(place.folder, filePath);
  // A quote or a backslash cannot be written in the query: such a file has no counts.
  if (/['\\]/.test(rel)) return { error: 'unsupported', message: 'The code graph cannot be asked about this file name' };
  const query = `MATCH (a)-[r:${USES}|${EXTENDS}]->(b) WHERE b.file_path = '${rel}' RETURN b.name, b.label, b.start_line, type(r), count(r)`;
  try {
    const { rows } = queryTable(await deps.query(place.projectId, place.folder, 'query_graph', { query, max_rows: MAX_COUNTS }));
    const symbols = new Map<string, SymbolCount>();
    for (const [name, label, start, type, count] of rows) {
      if (!COUNTED_KINDS.has(toText(label)) || !toNumber(start)) continue;
      const key = `${toText(name)}:${toNumber(start)}`;
      const symbol = symbols.get(key) ?? { name: toText(name), line: toNumber(start), users: 0, implementers: 0 };
      if (EXTENDS.split('|').includes(toText(type))) symbol.implementers += toNumber(count);
      else symbol.users += toNumber(count);
      symbols.set(key, symbol);
    }
    return { symbols: [...symbols.values()].sort((a, b) => a.line - b.line) };
  } catch (err) {
    return refusal(err);
  }
}
