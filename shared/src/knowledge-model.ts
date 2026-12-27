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

import { isRecord, isList, asRecord, asList, asText, textOrNull, RISKS, RISK_COLORS, shortName, parseLines, tableRows, symbol, ambiguity, riskOf, riskColor } from './knowledge-symbols';
import type { Raw } from './knowledge-symbols';
import { VIEWS, LENS_WORKSPACES, TRACE_MODES, INDEX_MODES, TOOL_PROFILES, CYPHER_EXAMPLES } from './knowledge-choices';
import { traceSides, traceLayout } from './knowledge-trace';
import { compareModel } from './knowledge-compare';
import type { SearchResults, CodeResults, Snippet, Outline, TraceTreeNode, TraceTree, Impact, TestImpact, ArchitectureSection, Architecture, Schema, IndexSummary, IndexGaps, GapCounts, DirGroup, ModuleState, ModuleKind, Modules, Coverage, QueryTable, AdrOutline, IndexJob } from './knowledge-types';

export type { Risk, Choice, KnowledgeSymbol, Ambiguity, SearchResults, CodeResults, Snippet, Outline, TraceSides, TraceTreeNode, TraceTree, TraceLayoutNode, TraceLayout, Impact, TestImpact, ArchitectureSection, Architecture, Schema, IndexSummary, IndexGaps, GapCounts, DirGroup, ModuleState, ModuleKind, KnowledgeModule, Modules, Coverage, QueryTable, AdrOutline, Comparison, IndexJob } from './knowledge-types';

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
