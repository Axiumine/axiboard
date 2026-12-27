// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data of the Search and Trace views and what opens them from anywhere in the tab (legacy
// project-knowledge-explore.js: knSearchState, knTraceState, knRunSearch, knRunTrace, knExpandNode,
// knLoadSymbol, knOpenSymbolPanel, knOpenTrace). No React in it: the views draw this data.
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { Ambiguity, CodeResults, KnowledgeSymbol, Outline, SearchResults, Snippet, TraceSides, TraceTree } from '../../../../shared/src/knowledge-model';
import { pageDeps } from './page-deps';
import { knCall, knRedraw, knRelPath, knSearchState, knState, knViewData } from './state';
import type { KnProject, KnResult } from './state';

// --- Search ---

export type SearchPage = (SearchResults & { kind: 'symbols' }) | (CodeResults & { kind: 'code' });

/** The Search view's data of a folder (tab-data.ts's KnSearchData, with its fields typed). */
export interface SearchView {
  init?: boolean;
  kind: string;
  query: string;
  label: string;
  meaning: boolean;
  namePattern: string;
  filePattern: string;
  regex: boolean;
  results: SearchPage | null;
  loading: boolean;
  error: unknown;
  symbol: SymbolState | null;
  autorun?: boolean;
}

/** The symbol the Search view's panel shows. */
export interface SymbolState {
  qn: string;
  data: Snippet | null;
  loading: boolean;
  error: unknown;
  outline: Outline | null;
  ambiguity?: Ambiguity;
}

export function knSearch(s: ReturnType<typeof knState>, folder: string): SearchView {
  knSearchState(s, folder); // its first values
  return knViewData<SearchView>(s, 'search', folder);
}

type Json = Record<string, unknown>;

export async function knRunSearch(project: KnProject, folder: string, d: SearchView, { more = false }: { more?: boolean } = {}): Promise<void> {
  const query = d.query.trim();
  if (!query && !d.namePattern.trim() && !d.filePattern.trim()) {
    d.results = null;
    return;
  }
  d.loading = true;
  d.error = null;
  let result: KnResult;
  if (d.kind === 'code') {
    const prev = d.results?.kind === 'code' ? d.results : null;
    const offset = more && prev ? prev.nextOffset || 0 : 0;
    const args: Json = { pattern: query, limit: 20, result_offset: offset, context: 0 };
    if (d.regex) args.regex = true;
    if (d.filePattern.trim()) args.file_pattern = d.filePattern.trim();
    result = await knCall('knowledgeQuery', project.id, folder, 'search_code', args);
    if (!result?.error) {
      const page = KnowledgeModel.codeResults(result);
      d.results = more && prev ? { ...page, kind: 'code', items: prev.items.concat(page.items), raw: prev.raw.concat(page.raw) } : { ...page, kind: 'code' };
    }
  } else {
    const prev = d.results?.kind === 'symbols' ? d.results : null;
    const offset = more && prev ? prev.nextOffset || 0 : 0;
    const args: Json = { limit: 30, offset };
    if (query) args.query = query;
    if (d.label) args.label = d.label;
    if (d.namePattern.trim()) args.name_pattern = d.namePattern.trim();
    if (d.filePattern.trim()) args.file_pattern = d.filePattern.trim();
    if (d.meaning && query && !more) args.semantic_query = [query];
    result = await knCall('knowledgeQuery', project.id, folder, 'search_graph', args);
    if (!result?.error) {
      const page = KnowledgeModel.searchResults(result);
      d.results = more && prev ? { ...page, kind: 'symbols', items: prev.items.concat(page.items), semantic: prev.semantic } : { ...page, kind: 'symbols' };
    }
  }
  d.loading = false;
  if (result?.error) d.error = result.error;
}

// --- The symbol panel ---

export async function knLoadSymbol(project: KnProject, folder: string, sym: SymbolState): Promise<void> {
  sym.loading = true;
  const r = await knCall('knowledgeQuery', project.id, folder, 'get_code_snippet', { qualified_name: sym.qn, include_neighbors: true, source_mode: 'auto' });
  sym.loading = false;
  if (r?.error) {
    sym.error = r.error;
    return;
  }
  const amb = KnowledgeModel.ambiguity(r);
  if (amb) {
    sym.ambiguity = amb;
    return;
  }
  sym.data = KnowledgeModel.snippetModel(r);
  const rel = knRelPath(folder, sym.data.file);
  if (rel) {
    const o = await knCall('knowledgeQuery', project.id, folder, 'get_file_outline', { file_path: rel, limit: 200 });
    sym.outline = o?.error ? null : KnowledgeModel.outlineModel(o);
  }
}

/** The project page's tab drawn: the Node Knowledge tab itself when it is the one on screen. */
function showKnowledgeTab(project: KnProject): void {
  if (pageDeps.projectTab(project) !== 'knowledge') pageDeps.showProjectTab(project, 'knowledge');
  else knRedraw(project);
}

/** Show a symbol in the Search view's panel, from anywhere in the tab. */
export function knOpenSymbolPanel(project: KnProject, folder: string, qn: string): void {
  const s = knState(project);
  const d = knSearch(s, folder);
  d.symbol = { qn, data: null, loading: false, error: null, outline: null };
  s.folder = folder;
  s.view = 'search';
  showKnowledgeTab(project);
}

// --- Trace ---

/** The Trace view's data of a folder (legacy knTraceState). */
export interface TraceView {
  init?: boolean;
  name: string;
  label?: string | null;
  mode: string;
  direction: string;
  depth: number;
  tests: boolean;
  show: string;
  tree: TraceTree | null;
  list: TraceSides | null;
  loading: boolean;
  error: unknown;
  ambiguity: Ambiguity | null;
  selected: string | null;
  raw?: unknown;
  notice?: string;
  autorun?: boolean;
  [key: string]: unknown;
}

export function knTraceState(s: ReturnType<typeof knState>, folder: string): TraceView {
  const d = knViewData<TraceView>(s, 'trace', folder);
  if (!d.init) Object.assign(d, { init: true, name: '', mode: 'calls', direction: 'both', depth: 3, tests: false, show: 'graph', tree: null, list: null, loading: false, error: null, ambiguity: null, selected: null });
  return d;
}

/** Open Trace on a symbol. */
export function knOpenTrace(project: KnProject, folder: string, qn: string, name?: string | null): void {
  const s = knState(project);
  const d = knTraceState(s, folder);
  d.name = qn;
  d.label = name || KnowledgeModel.shortName(qn);
  d.tree = null;
  d.list = null;
  d.ambiguity = null;
  d.selected = null;
  d.autorun = true;
  s.folder = folder;
  s.view = 'trace';
  knRedraw(project);
}

export function knTraceArgs(d: Pick<TraceView, 'mode' | 'tests'>, name: string, depth: number, direction: string): Json {
  const args: Json = { function_name: name, direction, depth, limit: 200, risk_labels: true };
  if (d.mode && d.mode !== 'calls') args.mode = d.mode;
  if (d.tests) args.include_tests = true;
  return args;
}

export async function knRunTrace(project: KnProject, folder: string, d: TraceView): Promise<void> {
  const name = d.name.trim();
  if (!name) return;
  d.loading = true;
  d.error = null;
  d.ambiguity = null;
  d.selected = null;
  const depth = d.show === 'graph' ? 1 : Math.max(1, Math.min(10, Number(d.depth) || 3));
  const r = await knCall('knowledgeQuery', project.id, folder, 'trace_path', knTraceArgs(d, name, depth, d.direction));
  d.loading = false;
  if (r?.error) {
    d.error = r.error;
    return;
  }
  const amb = KnowledgeModel.ambiguity(r);
  if (amb) {
    d.ambiguity = amb;
    return;
  }
  const sides = KnowledgeModel.traceSides(r);
  d.raw = sides.callers.length || sides.callees.length ? null : r;
  d.list = sides;
  if (d.show === 'graph') {
    const root = sides.root || name;
    d.tree = { qn: root, name: d.label || KnowledgeModel.shortName(root), callers: sides.callers.filter((n) => (n.hop || 1) === 1), callees: sides.callees.filter((n) => (n.hop || 1) === 1) };
  }
}

/** The node of the graph the layout names (KnowledgeModel.traceLayout's). */
export type TraceNode = KnowledgeModel.TraceLayoutNode;

/** Open a node of the graph: one more step on its side. */
export async function knExpandNode(project: KnProject, folder: string, d: TraceView, node: TraceNode): Promise<boolean> {
  const direction = node.side === 'callers' ? 'inbound' : 'outbound';
  const r = await knCall('knowledgeQuery', project.id, folder, 'trace_path', knTraceArgs(d, node.qn, 1, direction));
  if (r?.error || KnowledgeModel.ambiguity(r)) return false;
  const sides = KnowledgeModel.traceSides(r);
  const next: KnowledgeSymbol[] = (node.side === 'callers' ? sides.callers : sides.callees).filter((n) => (n.hop || 1) === 1);
  // The tree can go while CBM answers (another symbol opened in Trace): there is nothing to open then.
  d.tree = d.tree && KnowledgeModel.expandTrace(d.tree, node.id, next);
  return true;
}
