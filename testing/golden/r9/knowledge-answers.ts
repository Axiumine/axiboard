// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What CBM answers to knowledgeQuery, by tool (knowledge.fixtures.ts).

import { APP } from './knowledge-status';

// --- What CBM answers to knowledgeQuery, by tool ---

export const ARCHITECTURE = {
  total_nodes: 1200,
  total_edges: 3600,
  languages: {
    cols: ['language', 'files'],
    rows: [
      ['TypeScript', 120],
      ['Python', 30],
      ['Shell', 4],
    ],
  },
  packages: {
    cols: ['name', 'nodes', 'fan_in', 'fan_out'],
    rows: [
      ['src/api', 210, 14, 6],
      ['src/core', 480, 32, 18],
    ],
  },
  entry_points: {
    cols: ['qn', 'file'],
    rows: [
      ['work-demo-app.src.main.run', 'src/main.ts'],
      ['work-demo-app.src.cli.start', 'src/cli.ts'],
    ],
  },
  hotspots: {
    cols: ['qn', 'fan_in'],
    rows: [
      ['work-demo-app.src.core.parse', 41],
      ['work-demo-app.src.core.render', 17],
    ],
  },
  routes: {
    cols: ['method', 'path', 'handler'],
    rows: [
      ['GET', '/items', 'list_items'],
      ['POST', '/items', 'add_item'],
    ],
  },
  layers: {
    cols: ['layer', 'nodes'],
    rows: [
      ['ui', 120],
      ['domain', 340],
    ],
  },
  boundaries: { cols: ['from', 'to', 'calls'], rows: [['ui', 'domain', 55]] },
  clusters: {
    cols: ['label', 'members', 'top_nodes'],
    rows: [
      ['Auth', 12, ['login', 'logout', 'refresh']],
      ['Billing', 8, ['charge']],
    ],
  },
  node_labels: { cols: ['label', 'count'], rows: [['Function', 300]] },
  edge_types: { cols: ['type', 'count'], rows: [['CALLS', 900]] },
};

export const CYCLES = {
  cycles: [
    { size: 2, members: ['work-demo-app.src.a.ping', 'work-demo-app.src.b.pong'] },
    { size: 3, members: ['work-demo-app.src.x.one', 'work-demo-app.src.y.two', 'work-demo-app.src.z.three'] },
  ],
  cycles_total: 2,
};

export const SCHEMA = {
  node_labels: [
    { label: 'Function', count: 300 },
    { label: 'Class', count: 40 },
    { label: 'Route', count: 6 },
  ],
  edge_types: [
    { type: 'CALLS', count: 900 },
    { type: 'IMPORTS', count: 210 },
  ],
};

export const SEARCH_COLS = ['qn', 'name', 'label', 'file', 'lines'];

export const SEARCH_PAGE_1 = {
  cols: SEARCH_COLS,
  rows: [
    ['work-demo-app.src.config.parse_config', 'parse_config', 'Function', 'src/config.ts', '10-30'],
    ['work-demo-app.src.config.ConfigLoader', 'ConfigLoader', 'Class', 'src/config.ts', '40-90'],
    ['work-demo-app.src.util.parseArgs', 'parseArgs', 'Function', 'src/util.ts', '5-12'],
  ],
  total: 5,
  has_more: true,
  next_offset: 3,
  search_mode: 'bm25',
};

export const SEARCH_PAGE_2 = {
  cols: SEARCH_COLS,
  rows: [
    ['work-demo-app.src.ui.render', 'render', 'Function', 'src/ui.ts', '1-9'],
    ['work-demo-app.src.ui.Panel', 'Panel', 'Class', 'src/ui.ts', '12-40'],
  ],
  total: 5,
  has_more: false,
  search_mode: 'bm25',
};

export const SEMANTIC = {
  cols: SEARCH_COLS,
  rows: [['work-demo-app.src.settings.readSettings', 'readSettings', 'Function', 'src/settings.ts', '3-20']],
};

export const CODE_PAGE_1 = {
  cols: ['qn', 'name', 'label', 'file', 'lines', 'matches'],
  rows: [
    ['work-demo-app.src.main.run', 'run', 'Function', 'src/main.ts', '5-20', [{ line: 12 }, { line: 14 }]],
    ['work-demo-app.src.cli.start', 'start', 'Function', 'src/cli.ts', '1-8', [{ line: 3 }]],
  ],
  raw_matches: { cols: ['file', 'line', 'content'], rows: [['src/notes.md', 7, '   TODO call parse_config here   ']] },
  total_results: 4,
  total_grep_matches: 7,
  has_more: true,
  next_offset: 2,
};

export const CODE_PAGE_2 = {
  cols: ['qn', 'name', 'label', 'file', 'lines', 'matches'],
  rows: [['work-demo-app.src.ui.render', 'render', 'Function', 'src/ui.ts', '1-9', [{ line: 2 }, { line: 5 }]]],
  raw_matches: { cols: ['file', 'line', 'content'], rows: [] },
  total_results: 4,
  total_grep_matches: 9,
  has_more: false,
};

export const SNIPPET = {
  qualified_name: 'work-demo-app.src.config.parse_config',
  name: 'parse_config',
  label: 'Function',
  file_path: 'src/config.ts',
  start_line: 10,
  end_line: 12,
  source: 'export function parse_config() {\n  return readFile("config.json");\n}\n',
  source_mode: 'full',
  callers: 2,
  callees: 1,
  caller_names: ['run', 'load.ts'],
  callee_names: ['readFile'],
};

export const AMBIGUOUS = {
  status: 'ambiguous',
  message: 'More than one symbol is called parse.',
  suggestions: [
    { qualified_name: 'work-demo-app.src.config.parse', name: 'parse', label: 'Function', file_path: 'src/config.ts' },
    { qualified_name: 'work-demo-app.src.util.parse', name: 'parse', label: 'Function', file_path: 'src/util.ts' },
  ],
};

export const OUTLINE = {
  file_path: 'src/config.ts',
  cols: ['qn', 'name', 'label', 'lines'],
  rows: [
    ['work-demo-app.src.config.parse_config', 'parse_config', 'Function', '10-12'],
    ['work-demo-app.src.config.ConfigLoader', 'ConfigLoader', 'Class', '40-90'],
  ],
  total: 2,
};

const TRACE_COLS = ['qn', 'name', 'label', 'file', 'hop', 'risk'];

export const TRACE = {
  function: 'work-demo-app.src.config.parse_config',
  callers: {
    cols: TRACE_COLS,
    rows: [
      ['work-demo-app.src.main.run', 'run', 'Function', 'src/main.ts', 1, 'HIGH'],
      ['work-demo-app.src.load.load', 'load', 'Function', 'src/load.ts', 1, 'LOW'],
      ['work-demo-app.src.cli.start', 'start', 'Function', 'src/cli.ts', 2, 'MEDIUM'],
    ],
  },
  callees: { cols: TRACE_COLS, rows: [['work-demo-app.src.io.readFile', 'readFile', 'Function', 'src/io.ts', 1, 'CRITICAL']] },
  callers_total: 3,
  callees_total: 1,
};

export const TRACE_RUN = {
  function: 'work-demo-app.src.main.run',
  callers: {
    cols: TRACE_COLS,
    rows: [
      ['work-demo-app.src.cli.start', 'start', 'Function', 'src/cli.ts', 1, 'LOW'],
      ['work-demo-app.src.cli.boot', 'boot', 'Function', 'src/cli.ts', 1, null],
    ],
  },
  callees: { cols: TRACE_COLS, rows: [] },
  callers_total: 2,
  callees_total: 0,
};

export const TRACE_NOTHING = { function: 'work-demo-app.src.lonely.fn', callers: { cols: TRACE_COLS, rows: [] }, callees: { cols: TRACE_COLS, rows: [] }, note: 'no edges of this kind' };

export const IMPACT_PAGE_1 = {
  base: 'HEAD',
  changed_files: ['src/config.ts', 'src/main.ts'],
  changed_total: 2,
  seed_symbols: 3,
  impacted: [
    { qualified_name: 'work-demo-app.src.main.run', name: 'run', label: 'Function', file_path: 'src/main.ts', hop: 1, via_qn: 'work-demo-app.src.config.parse_config', via_edge: 'CALLS' },
    { qualified_name: 'work-demo-app.src.cli.start', name: 'start', label: 'Function', file_path: 'src/cli.ts', hop: 2, via_qn: 'work-demo-app.src.main.run', via_edge: 'HANDLES' },
  ],
  impacted_total: 3,
  impacted_has_more: true,
  impacted_next_cursor: 'cursor-2',
  impacted_modules: [
    { module: 'src/api', count: 2 },
    { module: 'src/cli', count: 1 },
  ],
};

export const IMPACT_PAGE_2 = {
  ...IMPACT_PAGE_1,
  impacted: [{ qualified_name: 'work-demo-app.src.ui.render', name: 'render', label: 'Function', file_path: 'src/ui.ts', hop: 3, via_qn: 'work-demo-app.src.cli.start', via_edge: 'CALLS' }],
  impacted_has_more: false,
  impacted_next_cursor: null,
};

export const IMPACT_NONE = { base: 'main', changed_files: [], changed_total: 0, seed_symbols: 0, impacted: [], impacted_total: 0 };

export const IMPACT_TESTS = {
  test_impact: { decision: 'run_subset', totals: { tests: 4, suites: 2 }, run_all_reasons: ['config changed'], warnings: ['single tests only for C harnesses'] },
};

export const QUERY_PAGE_1 = {
  columns: ['name', 'file_path'],
  rows: [
    ['main', 'src/main.ts'],
    ['parse', 'src/config.ts'],
  ],
  total: 3,
  has_more: true,
};

export const QUERY_PAGE_2 = { columns: ['name', 'file_path'], rows: [['render', 'src/ui.ts']], total: 3, has_more: false };

export const ADR_TEXT = '# Architecture decisions\n\n## Context\nA small tool.\n\n## Decision\nKeep it <simple>.\n';

export const ADR_OUTLINE = {
  headings: [
    { level: 1, heading: '# Architecture decisions', start_line: 1, end_line: 9 },
    { level: 2, heading: '## Context', start_line: 3, end_line: 5 },
    { level: 2, heading: '## Decision', start_line: 6, end_line: 9 },
  ],
  total_lines: 9,
  full_content_available: true,
};

export const GAPS = {
  parse_partial: {
    count: 2,
    files: [
      { path: 'src/gen/big.ts', error_ranges: '12-40' },
      { path: 'src/b.ts', error_ranges: '3-5,9-10' },
    ],
  },
  parse_unusable: { count: 1, files: [{ path: 'assets/blob.bin', reason: 'binary' }] },
  skipped: { count: 1, files: [{ path: 'src/huge.ts', reason: 'too large' }] },
  not_indexed: {
    files_count: 3,
    dirs_count: 3,
    files: [
      { path: 'node_modules/x/index.js', reason: 'ignored' },
      { path: 'dist/app.js', reason: 'ignored' },
      { path: 'notes.tmp', reason: 'ignore rule' },
    ],
    dirs: ['node_modules', 'a/node_modules', '.claude'],
  },
  coverage_note: 'A gap is recorded when the parser stops; a clean index is not proof.',
};

export const GAPS_CLEAN = { parse_partial: { count: 0, files: [] }, parse_unusable: { count: 0, files: [] }, skipped: { count: 0, files: [] }, not_indexed: { files_count: 0, dirs_count: 0, files: [], dirs: [] } };

export const COVERAGE_CHECK = {
  paths: [
    { path: 'src/a.ts', status: 'indexed', freshness: 'fresh', recommended_action: 'none' },
    { path: 'src/gen/big.ts', status: 'partial', freshness: 'stale', recommended_action: 'read_lines' },
  ],
  scopes: [{ scope: 'src/routes', status: 'partial', total: 2 }],
};

export const MODULES = {
  modules: [
    { path: `${APP}/vendor/lib`, rel: 'vendor/lib', kind: 'submodule', state: 'out', gaps: 0, graph: null, attached: false },
    { path: `${APP}/vendor/other`, rel: 'vendor/other', kind: 'clone', state: 'in', gaps: 2, graph: null, attached: false },
    { path: `${APP}/tools/own`, rel: 'tools/own', kind: 'checkout', state: 'own', gaps: 0, graph: 'work-own', attached: true },
  ],
  limited: true,
};

export const COMPARE = {
  base: { project: 'work-demo-app', node_count: 1200, edge_count: 3600 },
  target: { project: 'work-demo-app-feature', node_count: 1180, edge_count: 3500 },
  nodes: {
    added: {
      items: [
        { label: 'Function', qualified_name: 'work-demo-app-feature.src.cart.add', file_path: 'src/cart.ts' },
        { label: 'Project', qualified_name: 'work-demo-app-feature' },
      ],
      truncated: false,
    },
    removed: { items: [{ label: 'Function', qualified_name: 'work-demo-app.src.old.gone', file_path: 'src/old.ts' }], truncated: false },
  },
  edges: {
    added: { items: [{ type: 'CALLS', source: { qualified_name: 'work-demo-app-feature.src.cart.add', file_path: 'src/cart.ts' }, target: { qualified_name: 'work-demo-app-feature.src.core.parse' } }], truncated: true },
    removed: { items: [] },
  },
};

export const LENS = { enabled: true, reachable: true, port: 9749, url: 'http://127.0.0.1:9749/?project=work-demo-app', project: 'work-demo-app' };
