// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-ask.ts — what the Search, Trace, Impact, Query and Coverage views of Node Knowledge ask of
// codebase-memory-mcp, and how the pages of an answer are put together.
//
// Shared by the desktop app and the terminal: no DOM, no Node.
import { codeResults, impactModel, searchResults, shortName } from './knowledge-model';
import type { CodeResults, Impact, KnowledgeSymbol, SearchResults, TraceSides, TraceTree } from './knowledge-model';

type Args = Record<string, unknown>;

/** The kinds of symbol Search filters by; '' is any kind. */
const SYMBOL_KINDS: readonly string[] = ['', 'Function', 'Method', 'Class', 'Interface', 'Type', 'Struct', 'Enum', 'Route', 'Variable', 'Constant', 'Module', 'File'];

const TRACE_DIRECTIONS: readonly [string, string][] = [
  ['both', 'Both ways'],
  ['inbound', 'Who calls it'],
  ['outbound', 'What it calls'],
];

const IMPACT_FROM: readonly [string, string][] = [
  ['uncommitted', 'Uncommitted changes'],
  ['branch', 'This branch against its base'],
  ['since', 'Since a commit or tag'],
];

const IMPACT_SCOPES: readonly [string, string][] = [
  ['impact', 'Impact'],
  ['files', 'Files only'],
  ['tests', 'Tests'],
];

/** What the Search view's form holds. */
type SearchFilters = { query: string; label: string; meaning: boolean; namePattern: string; filePattern: string; regex: boolean };

type SymbolPage = SearchResults & { kind: 'symbols' };
type CodePage = CodeResults & { kind: 'code' };

/** No words and no pattern: there is nothing to search for. */
const nothingToSearch = (f: Pick<SearchFilters, 'query' | 'namePattern' | 'filePattern'>): boolean => !f.query.trim() && !f.namePattern.trim() && !f.filePattern.trim();

/** search_graph's filters that the form holds. */
function symbolFilters(f: SearchFilters, query: string): Args {
  const args: Args = {};
  if (query) args.query = query;
  if (f.label) args.label = f.label;
  if (f.namePattern.trim()) args.name_pattern = f.namePattern.trim();
  if (f.filePattern.trim()) args.file_pattern = f.filePattern.trim();
  return args;
}

/** The symbols' search: from the offset of the next page, or from the start, when meaning too is asked. */
function symbolSearchArgs(f: SearchFilters, prev: SymbolPage | null): Args {
  const query = f.query.trim();
  const args: Args = { limit: 30, offset: prev?.nextOffset || 0, ...symbolFilters(f, query) };
  if (f.meaning && query && !prev) args.semantic_query = [query];
  return args;
}

/** What search_graph answered, after the page it follows when there is one. */
function symbolPage(prev: SymbolPage | null, answer: unknown): SymbolPage {
  const next = searchResults(answer);
  return prev ? { ...next, kind: 'symbols', items: prev.items.concat(next.items), semantic: prev.semantic } : { ...next, kind: 'symbols' };
}

function codeSearchArgs(f: SearchFilters, prev: CodePage | null): Args {
  const args: Args = { pattern: f.query.trim(), limit: 20, result_offset: prev?.nextOffset || 0, context: 0 };
  if (f.regex) args.regex = true;
  if (f.filePattern.trim()) args.file_pattern = f.filePattern.trim();
  return args;
}

function codePage(prev: CodePage | null, answer: unknown): CodePage {
  const next = codeResults(answer);
  return prev ? { ...next, kind: 'code', items: prev.items.concat(next.items), raw: prev.raw.concat(next.raw) } : { ...next, kind: 'code' };
}

/** What detect_changes answered, its dependents after those of the page before it, when there is one. */
function impactAfter(prev: Impact | null, answer: unknown): Impact {
  const page = impactModel(answer);
  return prev?.impacted ? { ...page, impacted: prev.impacted.concat(page.impacted) } : page;
}

function traceArgs(name: string, asked: { mode: string; tests: boolean; depth: number; direction: string }): Args {
  const args: Args = { function_name: name, direction: asked.direction, depth: asked.depth, limit: 200, risk_labels: true };
  if (asked.mode && asked.mode !== 'calls') args.mode = asked.mode;
  if (asked.tests) args.include_tests = true;
  return args;
}

/** Whether a symbol of a trace is one call away from where it starts. */
const isOneStep = (n: KnowledgeSymbol): boolean => (n.hop || 1) === 1;

/** The graph as a trace opens it: the function asked for, with its callers and callees one call away. */
function traceRoot(sides: TraceSides, label: string | null | undefined, name: string): TraceTree {
  const root = sides.root || name;
  return { qn: root, name: label || shortName(root), callers: sides.callers.filter(isOneStep), callees: sides.callees.filter(isOneStep) };
}

/** A path without the separators it ends in (cut by hand: a pattern anchored at the end takes quadratic time). */
function withoutEndSeparators(path: string): string {
  let end = path.length;
  while (path[end - 1] === '/' || path[end - 1] === '\\') end--;
  return path.slice(0, end);
}

/** A file of a folder as Files names it: relative to the folder; null for one outside it. */
function relInFolder(folder: string, file: string): string | null {
  if (!file) return null;
  const root = withoutEndSeparators(folder);
  if (root && (file === root || file.startsWith(root + '/') || file.startsWith(root + '\\'))) return file.slice(root.length + 1);
  return file.startsWith('/') ? null : file;
}

/** check_index_coverage's arguments for what was typed: files, and folders (ending in /). Null when nothing was. */
function coverageArgs(typed: string): Args | null {
  const items = typed
    .split(/[,\n]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const paths = items.filter((p) => !/[\\/]$/.test(p)).slice(0, 128);
  const scopes = items
    .filter((p) => /[\\/]$/.test(p))
    .map(withoutEndSeparators)
    .filter(Boolean)
    .slice(0, 32);
  if (!paths.length && !scopes.length) return null;
  const args: Args = {};
  if (paths.length) args.paths = paths;
  if (scopes.length) args.scopes = scopes;
  return args;
}

/** A query kept under a name (the start of its text without one), over one of that name; the engine keeps 80 characters. */
function queriesWith(saved: readonly { name: string; query: string }[], name: string, query: string): { name: string; query: string }[] {
  const kept = (name.trim() || query.trim().slice(0, 40)).slice(0, 80);
  return [...saved.filter((q) => q.name !== kept), { name: kept, query }];
}

export { SYMBOL_KINDS, TRACE_DIRECTIONS, IMPACT_FROM, IMPACT_SCOPES, nothingToSearch, symbolSearchArgs, symbolPage, codeSearchArgs, codePage, impactAfter, traceArgs, isOneStep, traceRoot, withoutEndSeparators, relInFolder, coverageArgs, queriesWith };
export type { SearchFilters, SymbolPage, CodePage };
