// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-model.js — what the Node Knowledge tab shows, from the answers of
// codebase-memory-mcp (CBM) 0.12: its tables as rows of objects, symbols with
// their short name and lines, the two sides of a trace and their layout, the
// impact of a change, the architecture, index status and coverage, and the
// comparison of two graphs.
//
// CBM answers with tables: { cols, rows } or { cols, groups: [{ qn_prefix,
// file, rows }] } (qn = qn_prefix + "." + name), and query_graph with
// { columns, rows }. A name it cannot pin down comes back as
// { status: "ambiguous", suggestions }.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

export type Risk = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type Choice = { id: string; label: string; hint?: string; desktopOnly?: boolean };

/** A symbol from any CBM table. */
export type KnowledgeSymbol = {
  qn: string;
  name: string;
  label: string | null;
  file: string | null;
  start: number | null;
  end: number | null;
  rank?: number;
  in?: number;
  out?: number;
  fan_in?: number;
  hop?: number;
  risk?: Risk | null;
  strategy?: string;
  confidence?: number;
  matches?: number[];
  matches_omitted?: number;
};

export type Ambiguity = { message: string; suggestions: KnowledgeSymbol[] };

export type SearchResults = {
  items: KnowledgeSymbol[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
  mode: string | null;
  semantic: KnowledgeSymbol[];
  semanticTotal: number;
  semanticHasMore: boolean;
  semanticNextOffset: number | null;
};

export type CodeResults = {
  items: KnowledgeSymbol[];
  raw: { file: string | null; line: number | null; content: string }[];
  directories: { path: string; count: number }[];
  total: number;
  matches: number;
  hasMore: boolean;
  nextOffset: number | null;
};

export type Snippet = KnowledgeSymbol & {
  source: string;
  sourceMode: string | null;
  callers: number;
  callees: number;
  callerNames: string[];
  calleeNames: string[];
};

export type Outline = {
  file: string | null;
  items: KnowledgeSymbol[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
  docs: { section: string; file: string; line: number }[];
};

export type TraceSides = {
  root: string | null;
  callers: KnowledgeSymbol[];
  callees: KnowledgeSymbol[];
  callersTotal: number;
  calleesTotal: number;
  cursor: string | null;
};

/** A node of the trace tree; children are the next step on the same side, once opened. */
export type TraceTreeNode = { qn: string; name?: string; label?: string | null; risk?: string | null; children?: TraceTreeNode[] };
export type TraceTree = TraceTreeNode & { callers?: TraceTreeNode[]; callees?: TraceTreeNode[] };

export type TraceLayoutNode = {
  id: string;
  qn: string;
  name: string;
  label: string | null;
  risk: Risk | null;
  side: 'root' | 'callers' | 'callees';
  depth: number;
  expandable?: boolean;
  x: number;
  y: number;
};

export type TraceLayout = {
  nodes: TraceLayoutNode[];
  edges: { from: string; to: string; side: 'callers' | 'callees' }[];
  width: number;
  height: number;
  minX: number;
  maxX: number;
};

export type Impact = {
  base: string | null;
  mergeBase: string | null;
  changedFiles: string[];
  changedTotal: number;
  changedCursor: string | null;
  seeds: number;
  impacted: (KnowledgeSymbol & { via: string | null; viaName: string | null; viaEdge: string | null })[];
  impactedTotal: number;
  impactedCursor: string | null;
  modules: { module: string; count: number }[];
  truncated: boolean;
};

export type TestImpact = {
  decision: string | null;
  experimental: boolean;
  lanes: unknown[];
  tests: number;
  suites: number;
  runAllReasons: string[];
  warnings: string[];
};

export type ArchitectureSection = { id: string; title: string; columns: string[]; rows: Record<string, unknown>[] };
export type Architecture = {
  nodes: number;
  edges: number;
  sections: ArchitectureSection[];
  cycles: { size: number; members: string[] }[];
  cyclesTotal: number | null;
};

export type Schema = { labels: { label: string; count: number }[]; edges: { type: string; count: number }[]; adr: boolean };

export type IndexSummary = {
  status: string | null;
  nodes: number;
  edges: number;
  indexedAt: string | null;
  root: string | null;
  crossRepo: { status: string; lastRunAt: string | null; targets: string[]; edges: number; outcome: string | null };
  gaps: { partial: number; unusable: number; skipped: number; files: number; dirs: number };
  docs: { mentions: number } | null;
};

export type IndexGaps = {
  partial: { path: string; ranges: string | null }[];
  unusable: { path: string; reason: string | null }[];
  skipped: { path: string; reason: string | null }[];
  notIndexed: { path: string; reason: string | null }[];
  notIndexedDirs: string[];
  /** A list shorter than its count, or CBM said it cut one short. */
  truncated: boolean;
  /** Whole counts; the lists stop at the rows CBM sent (500 at most with diagnostics 'full'). */
  counts: GapCounts;
  listed: GapCounts;
  complete: { partial: boolean; unusable: boolean; skipped: boolean; notIndexed: boolean; notIndexedDirs: boolean };
  /** Left-out folders by name (".claude" in eight places is one group); `where` is each one's parent, '.' at the top. */
  dirsByName: DirGroup[];
  /** Files read in part, by their first folder. */
  partialByFolder: { folder: string; count: number }[];
  /** Why the listed files were left out. */
  reasons: { reason: string; count: number }[];
  note: string | null;
};

export type GapCounts = { partial: number; unusable: number; skipped: number; notIndexed: number; notIndexedDirs: number };

export type DirGroup = { name: string; count: number; where: string[] };

export type ModuleState = 'own' | 'in' | 'out' | 'unknown';

export type ModuleKind = 'submodule' | 'clone' | 'checkout';

/** A repository inside a folder of the tab (knowledge-modules). */
export type KnowledgeModule = {
  path: string;
  rel: string;
  kind: ModuleKind;
  /** own: a graph of its own; in: in this folder's graph; out: in no graph; unknown: this folder has no graph yet. */
  state: ModuleState;
  /** What CBM flagged inside it (with state 'in'). */
  gaps: number;
  graph: string | null;
  attached: boolean;
};

export type Modules = { modules: KnowledgeModule[]; limited: boolean };

export type Coverage = {
  signal: string | null;
  indexedAt: string | null;
  caveat: string | null;
  paths: { path: string; status: string | null; freshness: string | null; action: string | null; details: { path: string | null; kind: string | null; detail: string | null }[] }[];
  scopes: unknown[];
  hasMore: boolean;
};

export type QueryTable = { columns: string[]; rows: unknown[][]; total: number; hasMore: boolean; truncated: boolean; cursor: string | null };

export type AdrOutline = { headings: { level: number; title: string; start: number | null; end: number | null }[]; lines: number; hasMore: boolean; empty: boolean };

export type Comparison = {
  base: { project: string; nodes: number; edges: number; generation: string | null };
  target: { project: string; nodes: number; edges: number; generation: string | null };
  addedNodes: KnowledgeSymbol[];
  removedNodes: KnowledgeSymbol[];
  addedEdges: { type: string | null; from: string; to: string; fromFile: string | null }[];
  removedEdges: { type: string | null; from: string; to: string; fromFile: string | null }[];
  partial: boolean;
};

export type IndexJob = { state: string; mode?: string; kind?: 'index' | 'refresh'; startedAt?: number; finishedAt?: number | null; error?: string | null };

// CBM answers are untyped JSON: a non-object has no fields, a non-list no items, and a text field is read as String() gives it.
type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null;
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const asRecord = (value: unknown): Raw => (isRecord(value) ? value : {});
const asList = (value: unknown): unknown[] => (isList(value) ? value : []);
const asText = (value: unknown): string => String(value);
const textOrNull = (value: unknown): string | null => (value ? asText(value) : null);

const VIEWS: readonly Choice[] = Object.freeze([
  { id: 'overview', label: 'Overview' },
  { id: 'search', label: 'Search' },
  { id: 'trace', label: 'Trace' },
  { id: 'impact', label: 'Impact' },
  { id: 'query', label: 'Query' },
  { id: 'adr', label: 'ADR' },
  { id: 'coverage', label: 'Coverage' },
  { id: 'compare', label: 'Compare' },
  { id: 'lens', label: 'Lens', desktopOnly: true },
  { id: 'settings', label: 'Settings' },
]);

const LENS_WORKSPACES: readonly Choice[] = Object.freeze([
  { id: 'galaxy', label: 'Galaxy' },
  { id: 'explore', label: 'Explore' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'adr', label: 'ADR' },
  { id: 'coverage', label: 'Coverage' },
  { id: 'system', label: 'System' },
]);

const TRACE_MODES: readonly Choice[] = Object.freeze([
  { id: 'calls', label: 'Calls', hint: 'Who calls it and what it calls' },
  { id: 'data_flow', label: 'Data flow', hint: 'Where its values go' },
  { id: 'cross_service', label: 'Across services', hint: 'HTTP, gRPC and queue calls between services' },
  { id: 'topology', label: 'Topology', hint: 'From a route or a resource' },
  { id: 'deploy', label: 'Deploy', hint: 'What a CI job, script or Make rule deploys' },
  { id: 'run', label: 'Run', hint: 'From a service to the program it starts' },
]);

const INDEX_MODES: readonly Choice[] = Object.freeze([
  { id: 'full', label: 'Full', hint: 'Everything, with semantic links and docs' },
  { id: 'moderate', label: 'Moderate', hint: 'Code and calls, fewer extras' },
  { id: 'fast', label: 'Fast', hint: 'Structure and calls only' },
]);

const TOOL_PROFILES: readonly Choice[] = Object.freeze([
  { id: 'all', label: 'All tools' },
  { id: 'analysis', label: 'Analysis', hint: 'Read and analyse; no indexing or deleting' },
  { id: 'scout', label: 'Scout', hint: 'Search, trace and read code only' },
]);

const RISKS: readonly Risk[] = Object.freeze(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
// On the app's dark surfaces; the text beside each mark says the level too.
const RISK_COLORS: Readonly<Record<Risk | 'NONE', string>> = Object.freeze({ CRITICAL: '#e05070', HIGH: '#f0a050', MEDIUM: '#c9b458', LOW: '#6f9bd1', NONE: '#8a8aa0' });

const CYPHER_EXAMPLES: readonly { name: string; query: string }[] = Object.freeze([
  { name: 'What a function calls', query: "MATCH (f:Function)-[:CALLS]->(g) WHERE f.name = 'main' RETURN g.name, g.file_path LIMIT 50" },
  { name: 'Most called functions', query: 'MATCH (f)-[:CALLS]->(g:Function) RETURN g.name, g.file_path, count(f) AS callers ORDER BY callers DESC LIMIT 25' },
  { name: 'Functions nobody calls', query: 'MATCH (f:Function) WHERE NOT EXISTS { (f)<-[:CALLS]-() } RETURN f.name, f.file_path LIMIT 50' },
  { name: 'HTTP routes and handlers', query: 'MATCH (r:Route) OPTIONAL MATCH (h)-[:HANDLES]->(r) RETURN r.name, h.name, h.file_path LIMIT 100' },
  { name: 'Calls into other repositories', query: 'MATCH (a)-[r:CROSS_HTTP_CALLS]->(b) RETURN a.name, a.file_path, b.name, properties(r) LIMIT 50' },
  { name: 'Classes and what they inherit', query: 'MATCH (c:Class)-[:INHERITS]->(p) RETURN c.name, p.name, c.file_path LIMIT 50' },
  { name: 'Environment variables used', query: 'MATCH (n)-[:USAGE]->(e:EnvVar) RETURN e.name, count(n) AS uses ORDER BY uses DESC LIMIT 50' },
  { name: 'Files changed together', query: 'MATCH (a:File)-[r:FILE_CHANGES_WITH]->(b:File) RETURN a.file_path, b.file_path, properties(r) LIMIT 50' },
  { name: 'Tests of a function', query: "MATCH (t)-[:TESTS]->(f:Function) WHERE f.name = 'main' RETURN t.name, t.file_path" },
]);

// --- Tables and symbols ---

/** The last part of a qualified name, without the quotes CBM puts around names with dots or dashes. */
function shortName(qn: unknown): string {
  const text = asText(qn == null ? '' : qn);
  if (text.endsWith("'")) {
    const open = text.lastIndexOf("'", text.length - 2);
    if (open >= 0) return text.slice(open + 1, -1);
  }
  const dot = text.lastIndexOf('.');
  return dot >= 0 ? text.slice(dot + 1) : text;
}

/** "12-40" → { start: 12, end: 40 }. */
function parseLines(value: unknown): { start: number; end: number } | null {
  if (typeof value === 'number') return { start: value, end: value };
  const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(asText(value == null ? '' : value).trim());
  if (!m) return null;
  const start = Number(m[1]);
  return { start, end: m[2] ? Number(m[2]) : start };
}

function rowObject(cols: string[], row: unknown): Raw {
  const out: Raw = {};
  if (isList(row)) cols.forEach((col, i) => { out[col] = row[i]; });
  else if (isRecord(row)) Object.assign(out, row);
  return out;
}

/** A CBM table as rows of objects; grouped tables get qn and file from their group. */
function tableRows(table: unknown): Raw[] {
  if (!isRecord(table)) return [];
  const cols = (isList(table.cols) ? table.cols : asList(table.columns)).map(String);
  if (isList(table.groups)) {
    const out: Raw[] = [];
    for (const group of table.groups.map(asRecord)) {
      const prefix = typeof group.qn_prefix === 'string' ? group.qn_prefix : '';
      for (const row of asList(group.rows)) {
        const obj = rowObject(cols, row);
        if (obj.qn == null && obj.name != null) obj.qn = prefix ? `${prefix}.${asText(obj.name)}` : asText(obj.name);
        if (obj.file == null && group.file != null) obj.file = group.file;
        out.push(obj);
      }
    }
    return out;
  }
  return asList(table.rows).map(row => rowObject(cols, row));
}

const SYMBOL_EXTRAS = ['rank', 'in', 'out', 'fan_in', 'hop', 'risk', 'strategy', 'confidence', 'matches', 'matches_omitted'];

/** One symbol of any table: { qn, name, label, file, start, end, … }. */
function symbol(obj: unknown): KnowledgeSymbol {
  const o = asRecord(obj);
  const qn = o.qn != null ? asText(o.qn) : o.qualified_name != null ? asText(o.qualified_name) : '';
  const lines = parseLines(o.lines) || (o.start_line != null ? { start: Number(o.start_line), end: Number(o.end_line || o.start_line) } : null);
  const out: KnowledgeSymbol = {
    qn,
    name: o.name != null ? shortName(o.name) : shortName(qn),
    label: o.label != null ? asText(o.label) : null,
    file: o.file != null ? asText(o.file) : o.file_path != null ? asText(o.file_path) : null,
    start: lines ? lines.start : null,
    end: lines ? lines.end : null,
  };
  for (const key of SYMBOL_EXTRAS) if (o[key] !== undefined) Object.assign(out, { [key]: o[key] });
  if (out.risk != null) out.risk = riskOf(out.risk);
  return out;
}

/** CBM could not tell which symbol was meant: { message, suggestions } or null. */
function ambiguity(result: unknown): Ambiguity | null {
  const r = asRecord(result);
  if (r.status !== 'ambiguous') return null;
  return {
    message: asText(r.message || 'More than one symbol has this name.'),
    suggestions: asList(r.suggestions).map(symbol),
  };
}

/** search_graph: the text matches and the semantic ones, with paging. */
function searchResults(result: unknown): SearchResults {
  const r = asRecord(result);
  return {
    items: tableRows(r).map(symbol),
    total: Number(r.total) || 0,
    hasMore: !!r.has_more,
    nextOffset: r.next_offset != null ? Number(r.next_offset) : null,
    mode: textOrNull(r.search_mode),
    semantic: tableRows(r.semantic).map(symbol),
    semanticTotal: Number(r.semantic_total) || 0,
    semanticHasMore: !!r.semantic_has_more,
    semanticNextOffset: r.semantic_next_offset != null ? Number(r.semantic_next_offset) : null,
  };
}

/** search_code: symbols holding matches, plain matches outside any symbol, and where they are. */
function codeResults(result: unknown): CodeResults {
  const r = asRecord(result);
  const directories = isList(r.directories) ? [] : Object.entries(asRecord(r.directories)).map(([dir, count]) => ({ path: dir, count: Number(count) || 0 }));
  return {
    items: tableRows(r).map(symbol),
    raw: tableRows(r.raw_matches).map(m => ({ file: m.file != null ? asText(m.file) : null, line: Number(m.line) || null, content: m.content != null ? asText(m.content) : '' })),
    directories,
    total: Number(r.total_results) || 0,
    matches: Number(r.total_grep_matches) || 0,
    hasMore: !!r.has_more,
    nextOffset: r.next_offset != null ? Number(r.next_offset) : null,
  };
}

/** get_code_snippet: the symbol and its source. */
function snippetModel(result: unknown): Snippet {
  const r = asRecord(result);
  return {
    ...symbol(r),
    source: r.source != null ? asText(r.source) : '',
    sourceMode: textOrNull(r.source_mode),
    callers: Number(r.callers) || 0,
    callees: Number(r.callees) || 0,
    callerNames: asList(r.caller_names).map(String),
    calleeNames: asList(r.callee_names).map(String),
  };
}

/** get_file_outline: the declarations of a file in source order. */
function outlineModel(result: unknown): Outline {
  const r = asRecord(result);
  return {
    file: textOrNull(r.file_path),
    items: tableRows(r).map(symbol),
    total: Number(r.total) || 0,
    hasMore: !!r.has_more,
    nextOffset: r.has_more ? (Number(r.offset) || 0) + (Number(r.returned) || 0) : null,
    docs: asList(r.possibly_described_in).map(asRecord).map(d => ({ section: asText(d.section || ''), file: asText(d.file_path || ''), line: Number(d.start_line) || 0 })),
  };
}

// --- Risk ---

function riskOf(value: unknown): Risk | null {
  const v = asText(value == null ? '' : value).toUpperCase();
  return RISKS.find(risk => risk === v) || null;
}

function riskColor(value: unknown): string {
  return RISK_COLORS[riskOf(value) || 'NONE'];
}

// --- Trace ---

/** trace_path: { root, callers, callees } with each side sorted by hop. */
function traceSides(result: unknown): TraceSides {
  const r = asRecord(result);
  const byHop = (a: KnowledgeSymbol, b: KnowledgeSymbol) => (a.hop || 0) - (b.hop || 0);
  return {
    root: r.function != null ? asText(r.function) : null,
    callers: tableRows(r.callers).map(symbol).sort(byHop),
    callees: tableRows(r.callees).map(symbol).sort(byHop),
    callersTotal: Number(r.callers_total) || 0,
    calleesTotal: Number(r.callees_total) || 0,
    cursor: textOrNull(r.next_cursor || r.cursor),
  };
}

/**
 * Places a two-sided call tree: callers to the left of the root, callees to
 * the right, one column per step. Each node is { qn, name, risk?,
 * children? } where children are the next step on the same side (set when
 * the user opened that node). Leaves stack from the top; a parent sits in the
 * middle of its children. Edges point the way the calls go.
 */
type WorkNode = { node: TraceLayoutNode; kids: WorkNode[]; row: number };

function traceLayout(root: TraceTree | null, opts: { colWidth?: number; rowHeight?: number } = {}): TraceLayout {
  const colWidth = opts.colWidth || 200;
  const rowHeight = opts.rowHeight || 34;
  const placed: WorkNode[] = [];
  const edges: TraceLayout['edges'] = [];
  if (!root) return { nodes: [], edges, width: 0, height: 0, minX: 0, maxX: 0 };
  const top: WorkNode = { node: { id: 'root', qn: root.qn, name: root.name || shortName(root.qn), label: root.label || null, risk: riskOf(root.risk), side: 'root', depth: 0, x: 0, y: 0 }, kids: [], row: 0 };

  function place(list: TraceTreeNode[] | undefined, side: 'callers' | 'callees', depth: number, parentId: string, path: string): WorkNode[] {
    const column: WorkNode[] = [];
    for (const child of list || []) {
      const id = `${path}/${child.qn}`;
      const work: WorkNode = { node: { id, qn: child.qn, name: child.name || shortName(child.qn), label: child.label || null, risk: riskOf(child.risk), side, depth, expandable: child.children == null, x: (side === 'callers' ? -depth : depth) * colWidth, y: 0 }, kids: [], row: 0 };
      placed.push(work);
      edges.push(side === 'callees' ? { from: parentId, to: id, side } : { from: id, to: parentId, side });
      work.kids = place(child.children, side, depth + 1, id, id);
      column.push(work);
    }
    return column;
  }
  placed.push(top);
  const left = place(root.callers, 'callers', 1, 'root', 'c');
  const right = place(root.callees, 'callees', 1, 'root', 'e');

  function assignY(list: WorkNode[], next: number): number {
    let cursor = next;
    for (const work of list) {
      if (work.kids.length) {
        cursor = assignY(work.kids, cursor);
        const spanned = work.kids.map(kid => kid.row);
        work.row = (Math.min(...spanned) + Math.max(...spanned)) / 2;
      } else {
        work.row = cursor;
        cursor += 1;
      }
    }
    return cursor;
  }
  const leftRows = assignY(left, 0);
  const rightRows = assignY(right, 0);
  const rows = Math.max(leftRows, rightRows, 1);
  // Centre the shorter side and the root on the taller one.
  const shift = (list: WorkNode[], by: number): void => { for (const n of list) { n.row += by; shift(n.kids, by); } };
  if (leftRows < rows) shift(left, (rows - leftRows) / 2);
  if (rightRows < rows) shift(right, (rows - rightRows) / 2);
  top.row = (rows - 1) / 2;

  let minX = 0;
  let maxX = 0;
  for (const { node, row } of placed) {
    node.y = row * rowHeight;
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
  }
  return { nodes: placed.map(work => work.node), edges, width: maxX - minX + colWidth, height: rows * rowHeight, minX, maxX };
}

/** The tree with `children` set on the node at `path` (ids from traceLayout). */
function expandTrace(root: TraceTree, nodeId: string, children: TraceTreeNode[]): TraceTree {
  if (!root || !nodeId || nodeId === 'root') return root;
  const parts = nodeId.split('/');
  const sideKey = parts[0] === 'c' ? 'callers' : parts[0] === 'e' ? 'callees' : null;
  if (!sideKey) return root;
  const list = (root[sideKey] || []).map(n => ({ ...n }));
  const copy: TraceTree = { ...root, [sideKey]: list };
  let target: TraceTreeNode | undefined = list.find(n => n.qn === parts[1]);
  for (let i = 2; target && i < parts.length; i++) {
    target.children = (target.children || []).map(n => ({ ...n }));
    target = target.children.find(n => n.qn === parts[i]);
  }
  if (!target) return root;
  target.children = (children || []).map(n => ({ qn: n.qn, name: n.name, label: n.label, risk: n.risk }));
  return copy;
}

// --- Impact ---

/** detect_changes (scope impact or files): what changed and what depends on it. */
function impactModel(result: unknown): Impact {
  const r = asRecord(result);
  const impacted = (isList(r.impacted) ? r.impacted.map(asRecord) : tableRows(r.impacted)).map(item => ({
    ...symbol(item),
    via: item.via_qn != null ? asText(item.via_qn) : null,
    viaName: item.via_qn != null ? shortName(item.via_qn) : null,
    viaEdge: textOrNull(item.via_edge),
  }));
  return {
    base: textOrNull(r.base),
    mergeBase: textOrNull(r.merge_base),
    changedFiles: asList(r.changed_files).map(String),
    changedTotal: Number(r.changed_total) || 0,
    changedCursor: r.changed_has_more ? textOrNull(r.changed_next_cursor) : null,
    seeds: Number(r.seed_symbols) || 0,
    impacted,
    impactedTotal: Number(r.impacted_total) || 0,
    impactedCursor: r.impacted_has_more ? textOrNull(r.impacted_next_cursor) : null,
    modules: asList(r.impacted_modules).map(asRecord).map(m => ({ module: String(m.module), count: Number(m.count) || 0 })),
    truncated: !!r.truncated,
  };
}

/** detect_changes with scope tests (experimental in CBM 0.12). */
function testImpactModel(result: unknown): TestImpact {
  const t = asRecord(asRecord(result).test_impact);
  const totals = asRecord(t.totals);
  return {
    decision: textOrNull(t.decision),
    experimental: t.experimental !== false,
    lanes: asList(t.lanes),
    tests: Number(totals.tests) || 0,
    suites: Number(totals.suites) || 0,
    runAllReasons: asList(t.run_all_reasons).map(String),
    warnings: asList(t.warnings).map(w => (typeof w === 'string' ? w : JSON.stringify(w))),
  };
}

// --- Architecture, schema, index status, coverage ---

const ARCH_SECTIONS: readonly (readonly [key: string, title: string])[] = [
  ['languages', 'Languages'],
  ['packages', 'Packages'],
  ['entry_points', 'Entry points'],
  ['hotspots', 'Hotspots'],
  ['routes', 'Routes'],
  ['layers', 'Layers'],
  ['boundaries', 'Boundaries'],
  ['clusters', 'Clusters'],
  ['node_labels', 'Node kinds'],
  ['edge_types', 'Relationships'],
];

/** get_architecture: its tables in a fixed order, cycles apart. */
function architectureModel(result: unknown): Architecture {
  const r = asRecord(result);
  const sections: ArchitectureSection[] = [];
  for (const [key, title] of ARCH_SECTIONS) {
    const table = r[key];
    if (!isRecord(table)) continue;
    sections.push({ id: key, title, columns: asList(table.cols).map(String), rows: tableRows(table) });
  }
  return {
    nodes: Number(r.total_nodes) || 0,
    edges: Number(r.total_edges) || 0,
    sections,
    cycles: asList(r.cycles).map(asRecord).map(c => ({ size: Number(c.size) || asList(c.members).length, members: asList(c.members).map(String) })),
    cyclesTotal: r.cycles_total != null ? Number(r.cycles_total) : null,
  };
}

/** get_graph_schema: node kinds and relationships with their counts. */
function schemaModel(result: unknown): Schema {
  const r = asRecord(result);
  const counted = (v: unknown): Raw[] => (isList(v) ? v.map(asRecord) : tableRows(v));
  return { labels: counted(r.node_labels).map(x => ({ label: String(x.label), count: Number(x.count) || 0 })), edges: counted(r.edge_types).map(x => ({ type: String(x.type), count: Number(x.count) || 0 })), adr: !!r.adr_present };
}

function countOf(block: unknown, key = 'count'): number {
  return Number(asRecord(block)[key]) || 0;
}

/** index_status, short: readiness, size, freshness, cross-repo links and gaps. */
function indexSummary(status: unknown): IndexSummary {
  const s = asRecord(status);
  const cross = asRecord(s.cross_repo);
  const notIndexed = asRecord(s.not_indexed);
  return {
    status: textOrNull(s.status),
    nodes: Number(s.nodes) || 0,
    edges: Number(s.edges) || 0,
    indexedAt: textOrNull(s.indexed_at),
    root: textOrNull(s.root_path),
    crossRepo: {
      status: asText(cross.status || 'never_run'),
      lastRunAt: textOrNull(cross.last_run_at),
      targets: asList(cross.targets).map(String),
      edges: Number(cross.total_cross_edges) || 0,
      outcome: textOrNull(cross.outcome),
    },
    gaps: {
      partial: countOf(s.parse_partial),
      unusable: countOf(s.parse_unusable),
      skipped: countOf(s.skipped),
      files: countOf(notIndexed, 'files_count'),
      dirs: countOf(notIndexed, 'dirs_count'),
    },
    docs: isRecord(s.doc_links) ? { mentions: Number(s.doc_links.mentions) || 0 } : null,
  };
}

/** The first folder of a path in a graph ('.' for a file at its top). */
function topFolder(p: unknown): string {
  const parts = asText(p || '').split('/').filter(Boolean);
  return parts.length > 1 ? parts[0] : '.';
}

/** Paths counted by their first folder, most first. */
function byTopFolder(paths: string[]): { folder: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of paths) counts.set(topFolder(p), (counts.get(topFolder(p)) || 0) + 1);
  return [...counts].map(([folder, count]) => ({ folder, count })).sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder));
}

/**
 * Left-out folders by their name, most first: ".claude" in eight places is
 * one rule, not eight. `where` holds each place's parent ('.' at the top).
 */
function dirsByName(dirs: string[]): DirGroup[] {
  const groups = new Map<string, DirGroup>();
  for (const d of dirs) {
    const parts = String(d).replace(/\/+$/, '').split('/').filter(Boolean);
    if (!parts.length) continue;
    const name = parts[parts.length - 1];
    const where = parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
    const g = groups.get(name) || { name, count: 0, where: [] };
    g.count += 1;
    g.where.push(where);
    groups.set(name, g);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * index_status with verbose: the files the graph holds in part (with the
 * lines it could not read), could not read, skipped, and leaves out on
 * purpose (ignore rules, binary files), with why. Ask for `diagnostics:
 * 'full'`: 'summary' gives five rows of each list. CBM lists at most 500 rows
 * of each, so `counts` (whole) can exceed the lists; `listed` says how many
 * rows came, and `complete` whether a list is the whole of it.
 */
function indexGaps(status: unknown): IndexGaps {
  const s = asRecord(status);
  const entry = (f: unknown): Raw => (typeof f === 'string' ? { path: f } : asRecord(f));
  const files = <T>(block: unknown, fn: (f: Raw) => T): T[] => asList(asRecord(block).files).map(f => fn(entry(f)));
  const blocks = [s.parse_partial, s.parse_unusable, s.skipped, s.not_indexed];
  const partial = files(s.parse_partial, f => ({ path: asText(f.path || ''), ranges: f.error_ranges ? asText(f.error_ranges) : null }));
  const unusable = files(s.parse_unusable, f => ({ path: asText(f.path || ''), reason: textOrNull(f.reason || f.error) }));
  const skipped = files(s.skipped, f => ({ path: asText(f.path || ''), reason: textOrNull(f.reason) }));
  const notIndexed = files(s.not_indexed, f => ({ path: asText(f.path || ''), reason: textOrNull(f.reason) }));
  const notIndexedDirs = asList(asRecord(s.not_indexed).dirs).map(d => asText(typeof d === 'string' ? d : asRecord(d).path || '')).filter(Boolean);
  // The lists can be cut short; the counts are whole (never below what was listed).
  const counts = {
    partial: Math.max(countOf(s.parse_partial), partial.length),
    unusable: Math.max(countOf(s.parse_unusable), unusable.length),
    skipped: Math.max(countOf(s.skipped), skipped.length),
    notIndexed: Math.max(countOf(s.not_indexed, 'files_count'), notIndexed.length),
    notIndexedDirs: Math.max(countOf(s.not_indexed, 'dirs_count'), notIndexedDirs.length),
  };
  const listed = { partial: partial.length, unusable: unusable.length, skipped: skipped.length, notIndexed: notIndexed.length, notIndexedDirs: notIndexedDirs.length };
  const whole = (key: keyof GapCounts): boolean => listed[key] >= counts[key];
  const complete = { partial: whole('partial'), unusable: whole('unusable'), skipped: whole('skipped'), notIndexed: whole('notIndexed'), notIndexedDirs: whole('notIndexedDirs') };
  // Why files were left out, from the rows listed.
  const reasons = new Map<string, number>();
  for (const f of notIndexed) reasons.set(f.reason || 'other', (reasons.get(f.reason || 'other') || 0) + 1);
  return {
    partial,
    unusable,
    skipped,
    notIndexed,
    notIndexedDirs,
    truncated: blocks.some(b => asRecord(b).truncated) || Object.values(complete).some(c => !c),
    counts,
    listed,
    complete,
    dirsByName: dirsByName(notIndexedDirs),
    partialByFolder: byTopFolder(partial.map(f => f.path)),
    reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    note: textOrNull(s.coverage_note),
  };
}

/** knowledge.modules(): each repository inside a folder and where its code is. */
function modulesModel(result: unknown): Modules {
  const r = asRecord(result);
  const modules = asList(r.modules).map(asRecord).map(m => ({
    path: asText(m.path || ''),
    rel: asText(m.rel || ''),
    kind: (['submodule', 'clone', 'checkout'] satisfies ModuleKind[]).find(kind => kind === m.kind) || 'clone',
    state: (['own', 'in', 'out', 'unknown'] satisfies ModuleState[]).find(state => state === m.state) || 'unknown',
    gaps: Number(m.gaps) || 0,
    graph: m.graph ? asText(m.graph) : null,
    attached: !!m.attached,
  }));
  return { modules, limited: !!r.limited };
}

const MODULE_STATE_TEXT: Readonly<Record<ModuleState, string>> = Object.freeze({
  own: 'a graph of its own',
  in: 'in this graph',
  out: 'in no graph: this folder\'s rules leave it out',
  unknown: 'this folder has no graph yet',
});

const MODULE_KIND_TEXT: Readonly<Record<ModuleKind, string>> = Object.freeze({ submodule: 'submodule', clone: 'repository', checkout: 'checkout of another repository' });

/** check_index_coverage: each path asked about, and what to do with it. */
function coverageModel(result: unknown): Coverage {
  const r = asRecord(result);
  return {
    signal: textOrNull(r.signal),
    indexedAt: textOrNull(r.indexed_at),
    caveat: textOrNull(r.caveat),
    paths: asList(r.paths).map(asRecord).map(p => ({
      path: asText(p.path || p.requested_path || ''),
      status: textOrNull(p.status),
      freshness: textOrNull(p.freshness),
      action: textOrNull(p.recommended_action),
      details: asList(p.coverage).map(asRecord).map(c => ({ path: textOrNull(c.path), kind: textOrNull(c.kind), detail: textOrNull(c.detail) })),
    })),
    scopes: asList(r.scopes),
    hasMore: !!r.has_more,
  };
}

/** query_graph: columns and rows as CBM gives them, with paging. */
function queryTable(result: unknown): QueryTable {
  const r = asRecord(result);
  const columns = (isList(r.columns) ? r.columns : asList(r.cols)).map(String);
  return {
    columns,
    rows: asList(r.rows).map(row => (isList(row) ? row : columns.map(c => asRecord(row)[c]))),
    total: Number(r.total) || 0,
    hasMore: !!r.has_more,
    truncated: !!r.truncated,
    cursor: textOrNull(r.next_cursor),
  };
}

/** A cell of a query result as text. */
function cellText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value); } catch { return asText(value); }
}

// --- ADR ---

/** manage_adr outline: the headings. */
function adrOutline(result: unknown): AdrOutline {
  const r = asRecord(result);
  return {
    headings: asList(r.headings).map(asRecord).map(h => ({
      level: Number(h.level) || 1,
      title: asText(h.heading || '').replace(/^#+\s*/, ''),
      start: Number(h.start_line) || null,
      end: Number(h.end_line) || null,
    })),
    lines: Number(r.total_lines) || 0,
    hasMore: !!r.sections_has_more,
    empty: !r.full_content_available && !asList(r.headings).length,
  };
}

/** The UTF-8 size of a text, against the ADR limit (8000 bytes). */
function utf8Bytes(text: string | null | undefined): number {
  let bytes = 0;
  const s = String(text == null ? '' : text);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }
    else bytes += 3;
  }
  return bytes;
}

// --- Compare ---

function withoutProject(qn: unknown, project: string): string {
  const text = asText(qn || '');
  if (project && text === project) return '';
  if (project && text.startsWith(project + '.')) return text.slice(project.length + 1);
  return text;
}

/**
 * compare_graphs between two CBM projects. Its identities carry each
 * project's name, so two projects differ everywhere: the names are taken off
 * and what is left on both sides is dropped. When CBM cut its lists short
 * the result is partial.
 */
function compareModel(result: unknown): Comparison {
  const r = asRecord(result);
  const base = asRecord(r.base), target = asRecord(r.target);
  const nodes = asRecord(r.nodes), edges = asRecord(r.edges);
  const baseName = asText(base.project || ''), targetName = asText(target.project || '');
  const end = (e: Raw, side: 'source' | 'target', project: string) => withoutProject(asRecord(e[side]).qualified_name, project);
  const nodeKey = (n: Raw, project: string) => `${asText(n.label || '')}|${withoutProject(n.qualified_name, project)}`;
  const edgeKey = (e: Raw, project: string) => `${asText(e.type || '')}|${end(e, 'source', project)}|${end(e, 'target', project)}`;
  const list = (block: unknown): Raw[] => asList(asRecord(block).items).map(asRecord);
  const nodesAdded = list(nodes.added);
  const nodesRemoved = list(nodes.removed);
  const edgesAdded = list(edges.added);
  const edgesRemoved = list(edges.removed);
  const removedNodeKeys = new Set(nodesRemoved.map(n => nodeKey(n, baseName)));
  const addedNodeKeys = new Set(nodesAdded.map(n => nodeKey(n, targetName)));
  const removedEdgeKeys = new Set(edgesRemoved.map(e => edgeKey(e, baseName)));
  const addedEdgeKeys = new Set(edgesAdded.map(e => edgeKey(e, targetName)));
  const node = (n: Raw, project: string): KnowledgeSymbol => ({ ...symbol({ qn: withoutProject(n.qualified_name, project) || project, label: n.label, file: n.file_path === '{}' ? null : n.file_path }) });
  const edge = (e: Raw, project: string) => ({ type: textOrNull(e.type), from: shortName(end(e, 'source', project)), to: shortName(end(e, 'target', project)), fromFile: asRecord(e.source).file_path === '{}' ? null : textOrNull(asRecord(e.source).file_path) });
  const isStructural = (n: Raw) => n.label === 'Project' || n.label === 'Branch';
  const partial = [nodes.added, nodes.removed, edges.added, edges.removed].some(b => asRecord(b).truncated);
  return {
    base: { project: baseName, nodes: Number(base.node_count) || 0, edges: Number(base.edge_count) || 0, generation: textOrNull(base.generation) },
    target: { project: targetName, nodes: Number(target.node_count) || 0, edges: Number(target.edge_count) || 0, generation: textOrNull(target.generation) },
    addedNodes: nodesAdded.filter(n => !isStructural(n) && !removedNodeKeys.has(nodeKey(n, targetName))).map(n => node(n, targetName)),
    removedNodes: nodesRemoved.filter(n => !isStructural(n) && !addedNodeKeys.has(nodeKey(n, baseName))).map(n => node(n, baseName)),
    addedEdges: edgesAdded.filter(e => !removedEdgeKeys.has(edgeKey(e, targetName)) && e.type !== 'HAS_BRANCH').map(e => edge(e, targetName)),
    removedEdges: edgesRemoved.filter(e => !addedEdgeKeys.has(edgeKey(e, baseName)) && e.type !== 'HAS_BRANCH').map(e => edge(e, baseName)),
    partial,
  };
}

// --- Jobs and names ---

const JOB_TEXT: Record<string, string> = { queued: 'Waiting to index', running: 'Indexing…', cancelling: 'Stopping…', succeeded: 'Indexed', failed: 'Indexing failed', cancelled: 'Indexing stopped' };

function jobText(job: Pick<IndexJob, 'state' | 'kind' | 'error'> | null | undefined): string {
  if (!job) return '';
  const base = JOB_TEXT[job.state] || String(job.state || '');
  if (job.kind === 'refresh' && job.state === 'running') return 'Refreshing…';
  return job.state === 'failed' && job.error ? `${base}: ${job.error}` : base;
}

function jobActive(job: Pick<IndexJob, 'state'> | null | undefined): boolean {
  return !!job && (job.state === 'queued' || job.state === 'running' || job.state === 'cancelling');
}

/** "2026-11-23T11:25:16Z" → a short relative time ("5 min ago"), for status lines. */
function ago(iso: string | null | undefined, now?: number): string {
  const t = Date.parse(String(iso));
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round(((now == null ? Date.now() : now) - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export {
  VIEWS,
  LENS_WORKSPACES,
  TRACE_MODES,
  INDEX_MODES,
  TOOL_PROFILES,
  RISKS,
  RISK_COLORS,
  CYPHER_EXAMPLES,
  shortName,
  parseLines,
  tableRows,
  symbol,
  ambiguity,
  searchResults,
  codeResults,
  snippetModel,
  outlineModel,
  riskOf,
  riskColor,
  traceSides,
  traceLayout,
  expandTrace,
  impactModel,
  testImpactModel,
  architectureModel,
  schemaModel,
  indexSummary,
  indexGaps,
  dirsByName,
  byTopFolder,
  modulesModel,
  MODULE_STATE_TEXT,
  MODULE_KIND_TEXT,
  coverageModel,
  queryTable,
  cellText,
  adrOutline,
  utf8Bytes,
  compareModel,
  jobText,
  jobActive,
  ago,
};
