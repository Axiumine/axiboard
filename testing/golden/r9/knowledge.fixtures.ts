// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab as a whole (legacy project-knowledge-view.js, -explore.js,
// -analysis.js, -lens.js, -agents.js and -links.js over the shared
// knowledge-model.js): scenarios that drive the tab the way the project page
// does, through the globals the tab publishes (renderKnowledgeTab, knRenderSideCard,
// knOpenImpact, knOpenFileSymbols, knOpenSearch, knGitMenuItems, knImpactButtonHtml,
// knIsAttached, knInstallAgents) and through DOM interactions. The legacy
// capture (knowledge.capture.test.ts) and the React side run the same scenarios on
// the same page (knowledge.page.ts) and record the same things: the view's
// normalized HTML, the window.api calls, the dialogs, menus and page actions the tab
// triggered (stand-ins recorded by name), the Lens host outside the page body.
// Made-up demo data only.

export const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

export const ROOT = '/work/demo';
export const APP = '/work/demo-app';
export const API = '/work/demo-api';
export const WORKTREE = '/work/demo-app.worktrees/feature-cart';

export type ProjectVariant = 'full' | 'single' | 'bare' | 'empty';

/** The project row the page gives the tab. */
export function projectOf(variant: ProjectVariant): Record<string, unknown> {
  const id = 'p1';
  if (variant === 'single') return { id, root: ROOT, folders: [{ path: APP, mode: 'in-place' }] };
  if (variant === 'bare') return { id, root: ROOT, folders: [] };
  if (variant === 'empty') return { id, folders: [] };
  return {
    id, root: ROOT,
    folders: [
      { path: APP, mode: 'in-place' },
      { path: API, mode: 'in-place' },
      { path: WORKTREE, mode: 'worktree', sourcePath: APP, branch: 'feature/cart' },
    ],
  };
}

// --- CBM's status (getKnowledgeStatus) ---

export const BINARY = {
  found: { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', source: 'agents', ok: true },
  minimum: '0.12.1', pinned: '0.12.1', latest: '0.12.1', updateAvailable: false, canDownload: true,
  installDir: '/home/demo/.local/bin', releasePage: 'https://example.test/cbm/releases', download: null,
};
export const SETTINGS = { enabled: true, autoRefresh: true, mode: 'full', crossRepo: true, toolProfile: 'all', savedQueries: [] as unknown[] };
export const AGENTS = { claude: 'global', codex: 'session', opencode: 'session' };

type Json = Record<string, unknown>;

export function folderStatus(path: string, fields: Json = {}): Json {
  return { path, name: null, indexed: false, index: null, job: null, shared: false, inner: [], ...fields };
}

export function indexedFolder(path: string, name: string, nodes: number, minutes: number, fields: Json = {}): Json {
  return folderStatus(path, {
    name, indexed: true,
    index: {
      status: 'ready', nodes, edges: nodes * 3, indexed_at: ago(minutes), root_path: path,
      cross_repo: { status: 'never_run' },
    },
    ...fields,
  });
}

/** The status of the full project: the project folder, two repositories and a worktree, all indexed. */
export function fullStatus(): Json {
  return {
    binary: { ...BINARY }, client: { running: true }, settings: { ...SETTINGS }, agents: { ...AGENTS },
    folders: [
      indexedFolder(ROOT, 'work-demo', 300, 90, { mode: 'project' }),
      indexedFolder(APP, 'work-demo-app', 1200, 5, {
        mode: 'in-place',
        index: {
          status: 'ready', nodes: 1200, edges: 3600, indexed_at: ago(5), root_path: APP,
          cross_repo: { status: 'ran', targets: ['demo-api'], total_cross_edges: 12 },
          parse_partial: { count: 2 }, parse_unusable: { count: 1 }, skipped: { count: 1 },
          not_indexed: { files_count: 3, dirs_count: 3 },
        },
        inner: [{ name: 'work-demo-app-src', rel: 'src' }],
      }),
      indexedFolder(API, 'demo-api', 800, 65, { mode: 'in-place', shared: true }),
      indexedFolder(WORKTREE, 'work-demo-app-feature', 1180, 20, { mode: 'worktree', sourcePath: APP, branch: 'feature/cart' }),
    ],
  };
}

/** Like fullStatus, with the folders `edit` rewrites (by path). */
export function withFolder(status: Json, path: string, edit: (folder: Json) => Json): Json {
  return { ...status, folders: (status.folders as Json[]).map(f => (f.path === path ? edit(f) : f)) };
}

/** The status of a project that has one repository, not indexed yet. */
export function freshStatus(variant: 'single' | 'bare' = 'single'): Json {
  const folders = variant === 'bare'
    ? [folderStatus(ROOT, { mode: 'project' })]
    : [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place' })];
  return { binary: { ...BINARY }, client: { running: false }, settings: { ...SETTINGS, mode: 'moderate' }, agents: { ...AGENTS }, folders };
}

export function noBinaryStatus(fields: Json = {}): Json {
  return { binary: { ...BINARY, found: null, download: null, ...fields }, client: {}, settings: { ...SETTINGS }, agents: {}, folders: [] };
}

// --- What CBM answers to knowledgeQuery, by tool ---

export const ARCHITECTURE = {
  total_nodes: 1200, total_edges: 3600,
  languages: { cols: ['language', 'files'], rows: [['TypeScript', 120], ['Python', 30], ['Shell', 4]] },
  packages: { cols: ['name', 'nodes', 'fan_in', 'fan_out'], rows: [['src/api', 210, 14, 6], ['src/core', 480, 32, 18]] },
  entry_points: { cols: ['qn', 'file'], rows: [['work-demo-app.src.main.run', 'src/main.ts'], ['work-demo-app.src.cli.start', 'src/cli.ts']] },
  hotspots: { cols: ['qn', 'fan_in'], rows: [['work-demo-app.src.core.parse', 41], ['work-demo-app.src.core.render', 17]] },
  routes: { cols: ['method', 'path', 'handler'], rows: [['GET', '/items', 'list_items'], ['POST', '/items', 'add_item']] },
  layers: { cols: ['layer', 'nodes'], rows: [['ui', 120], ['domain', 340]] },
  boundaries: { cols: ['from', 'to', 'calls'], rows: [['ui', 'domain', 55]] },
  clusters: { cols: ['label', 'members', 'top_nodes'], rows: [['Auth', 12, ['login', 'logout', 'refresh']], ['Billing', 8, ['charge']]] },
  node_labels: { cols: ['label', 'count'], rows: [['Function', 300]] },
  edge_types: { cols: ['type', 'count'], rows: [['CALLS', 900]] },
};
export const CYCLES = {
  cycles: [{ size: 2, members: ['work-demo-app.src.a.ping', 'work-demo-app.src.b.pong'] }, { size: 3, members: ['work-demo-app.src.x.one', 'work-demo-app.src.y.two', 'work-demo-app.src.z.three'] }],
  cycles_total: 2,
};
export const SCHEMA = {
  node_labels: [{ label: 'Function', count: 300 }, { label: 'Class', count: 40 }, { label: 'Route', count: 6 }],
  edge_types: [{ type: 'CALLS', count: 900 }, { type: 'IMPORTS', count: 210 }],
};

const SEARCH_COLS = ['qn', 'name', 'label', 'file', 'lines'];
export const SEARCH_PAGE_1 = {
  cols: SEARCH_COLS,
  rows: [
    ['work-demo-app.src.config.parse_config', 'parse_config', 'Function', 'src/config.ts', '10-30'],
    ['work-demo-app.src.config.ConfigLoader', 'ConfigLoader', 'Class', 'src/config.ts', '40-90'],
    ['work-demo-app.src.util.parseArgs', 'parseArgs', 'Function', 'src/util.ts', '5-12'],
  ],
  total: 5, has_more: true, next_offset: 3, search_mode: 'bm25',
};
export const SEARCH_PAGE_2 = {
  cols: SEARCH_COLS,
  rows: [
    ['work-demo-app.src.ui.render', 'render', 'Function', 'src/ui.ts', '1-9'],
    ['work-demo-app.src.ui.Panel', 'Panel', 'Class', 'src/ui.ts', '12-40'],
  ],
  total: 5, has_more: false, search_mode: 'bm25',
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
  total_results: 4, total_grep_matches: 7, has_more: true, next_offset: 2,
};
export const CODE_PAGE_2 = {
  cols: ['qn', 'name', 'label', 'file', 'lines', 'matches'],
  rows: [['work-demo-app.src.ui.render', 'render', 'Function', 'src/ui.ts', '1-9', [{ line: 2 }, { line: 5 }]]],
  raw_matches: { cols: ['file', 'line', 'content'], rows: [] },
  total_results: 4, total_grep_matches: 9, has_more: false,
};
export const SNIPPET = {
  qualified_name: 'work-demo-app.src.config.parse_config', name: 'parse_config', label: 'Function',
  file_path: 'src/config.ts', start_line: 10, end_line: 12,
  source: 'export function parse_config() {\n  return readFile("config.json");\n}\n', source_mode: 'full',
  callers: 2, callees: 1, caller_names: ['run', 'load.ts'], callee_names: ['readFile'],
};
export const AMBIGUOUS = {
  status: 'ambiguous', message: 'More than one symbol is called parse.',
  suggestions: [
    { qualified_name: 'work-demo-app.src.config.parse', name: 'parse', label: 'Function', file_path: 'src/config.ts' },
    { qualified_name: 'work-demo-app.src.util.parse', name: 'parse', label: 'Function', file_path: 'src/util.ts' },
  ],
};
export const OUTLINE = {
  file_path: 'src/config.ts', cols: ['qn', 'name', 'label', 'lines'],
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
  callers_total: 3, callees_total: 1,
};
export const TRACE_RUN = {
  function: 'work-demo-app.src.main.run',
  callers: { cols: TRACE_COLS, rows: [['work-demo-app.src.cli.start', 'start', 'Function', 'src/cli.ts', 1, 'LOW'], ['work-demo-app.src.cli.boot', 'boot', 'Function', 'src/cli.ts', 1, null]] },
  callees: { cols: TRACE_COLS, rows: [] },
  callers_total: 2, callees_total: 0,
};
export const TRACE_NOTHING = { function: 'work-demo-app.src.lonely.fn', callers: { cols: TRACE_COLS, rows: [] }, callees: { cols: TRACE_COLS, rows: [] }, note: 'no edges of this kind' };
export const IMPACT_PAGE_1 = {
  base: 'HEAD', changed_files: ['src/config.ts', 'src/main.ts'], changed_total: 2, seed_symbols: 3,
  impacted: [
    { qualified_name: 'work-demo-app.src.main.run', name: 'run', label: 'Function', file_path: 'src/main.ts', hop: 1, via_qn: 'work-demo-app.src.config.parse_config', via_edge: 'CALLS' },
    { qualified_name: 'work-demo-app.src.cli.start', name: 'start', label: 'Function', file_path: 'src/cli.ts', hop: 2, via_qn: 'work-demo-app.src.main.run', via_edge: 'HANDLES' },
  ],
  impacted_total: 3, impacted_has_more: true, impacted_next_cursor: 'cursor-2', impacted_modules: [{ module: 'src/api', count: 2 }, { module: 'src/cli', count: 1 }],
};
export const IMPACT_PAGE_2 = {
  ...IMPACT_PAGE_1,
  impacted: [{ qualified_name: 'work-demo-app.src.ui.render', name: 'render', label: 'Function', file_path: 'src/ui.ts', hop: 3, via_qn: 'work-demo-app.src.cli.start', via_edge: 'CALLS' }],
  impacted_has_more: false, impacted_next_cursor: null,
};
export const IMPACT_NONE = { base: 'main', changed_files: [], changed_total: 0, seed_symbols: 0, impacted: [], impacted_total: 0 };
export const IMPACT_TESTS = {
  test_impact: { decision: 'run_subset', totals: { tests: 4, suites: 2 }, run_all_reasons: ['config changed'], warnings: ['single tests only for C harnesses'] },
};
export const QUERY_PAGE_1 = { columns: ['name', 'file_path'], rows: [['main', 'src/main.ts'], ['parse', 'src/config.ts']], total: 3, has_more: true };
export const QUERY_PAGE_2 = { columns: ['name', 'file_path'], rows: [['render', 'src/ui.ts']], total: 3, has_more: false };
export const ADR_TEXT = '# Architecture decisions\n\n## Context\nA small tool.\n\n## Decision\nKeep it <simple>.\n';
export const ADR_OUTLINE = {
  headings: [
    { level: 1, heading: '# Architecture decisions', start_line: 1, end_line: 9 },
    { level: 2, heading: '## Context', start_line: 3, end_line: 5 },
    { level: 2, heading: '## Decision', start_line: 6, end_line: 9 },
  ],
  total_lines: 9, full_content_available: true,
};
export const GAPS = {
  parse_partial: { count: 2, files: [{ path: 'src/gen/big.ts', error_ranges: '12-40' }, { path: 'src/b.ts', error_ranges: '3-5,9-10' }] },
  parse_unusable: { count: 1, files: [{ path: 'assets/blob.bin', reason: 'binary' }] },
  skipped: { count: 1, files: [{ path: 'src/huge.ts', reason: 'too large' }] },
  not_indexed: {
    files_count: 3, dirs_count: 3,
    files: [{ path: 'node_modules/x/index.js', reason: 'ignored' }, { path: 'dist/app.js', reason: 'ignored' }, { path: 'notes.tmp', reason: 'ignore rule' }],
    dirs: ['node_modules', 'a/node_modules', '.claude'],
  },
  coverage_note: 'A gap is recorded when the parser stops; a clean index is not proof.',
};
export const GAPS_CLEAN = { parse_partial: { count: 0, files: [] }, parse_unusable: { count: 0, files: [] }, skipped: { count: 0, files: [] }, not_indexed: { files_count: 0, dirs_count: 0, files: [], dirs: [] } };
export const COVERAGE_CHECK = {
  paths: [{ path: 'src/a.ts', status: 'indexed', freshness: 'fresh', recommended_action: 'none' }, { path: 'src/gen/big.ts', status: 'partial', freshness: 'stale', recommended_action: 'read_lines' }],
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
    added: { items: [{ label: 'Function', qualified_name: 'work-demo-app-feature.src.cart.add', file_path: 'src/cart.ts' }, { label: 'Project', qualified_name: 'work-demo-app-feature' }], truncated: false },
    removed: { items: [{ label: 'Function', qualified_name: 'work-demo-app.src.old.gone', file_path: 'src/old.ts' }], truncated: false },
  },
  edges: {
    added: { items: [{ type: 'CALLS', source: { qualified_name: 'work-demo-app-feature.src.cart.add', file_path: 'src/cart.ts' }, target: { qualified_name: 'work-demo-app-feature.src.core.parse' } }], truncated: true },
    removed: { items: [] },
  },
};
export const LENS = { enabled: true, reachable: true, port: 9749, url: 'http://127.0.0.1:9749/?project=work-demo-app', project: 'work-demo-app' };

// --- The driver ---

export interface Rect { left: number; top: number; width: number; height: number }

/** What the driver lets a scenario do; each side implements it on its page. */
export interface Driver {
  /** The answer of getKnowledgeStatus from now on (it is copied at each call). */
  status(status: unknown): void;
  /** The answer of an IPC method (a value, or a function of its arguments), from now on. */
  answer(method: string, value: unknown): void;
  /** The answer of knowledgeQuery for a CBM tool (a value, or a function of (args, folder)). */
  tool(name: string, value: unknown): void;
  /** The next call of the method stays pending until release(). */
  hold(method: string): void;
  release(method: string, value?: unknown): void;
  /** Whether window.createEditableViewer and window.createCodeEditor exist (fake editors). */
  editors(on: boolean): void;
  /** When the Files tab's editor shows the file selected for it: with the tab, only after openFileInProjectEditor, or never. */
  editorAppears(mode: 'now' | 'late' | 'never'): void;
  /** Where the Lens slot sits on the page (null: no size, as when hidden). */
  slot(rect: Rect | null): void;
  /** The app's accent colour and theme; fires the events the page fires. */
  theme(change: { accent?: string; name?: string | null }): Promise<void>;
  /** The project page on the Node Knowledge tab: renderKnowledgeTab(project, #ws-body), then the view if given. */
  open(view?: string): Promise<void>;
  /** The page drawn again (a projects-changed): a new #ws-body, renderKnowledgeTab on it. */
  redraw(): Promise<void>;
  /** Another tab of the project page is on screen: its body is not the tab's. */
  showTab(tab: string): Promise<void>;
  /** knRenderSideCard(project, #ws-kn-card) of the project's Overview. */
  sideCard(): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  /** A click on a checkbox: it flips and fires input and change. */
  toggle(selector: string): Promise<void>;
  submit(selector: string): Promise<void>;
  keydown(selector: string, key: string, init?: object): Promise<void>;
  /**
   * Before a click whose legacy handler fails after its first await (it reads event.currentTarget, which is null
   * by then, to enable its button again): the failure of the handler is swallowed instead of ending the run.
   * Does nothing for a handler React attaches.
   */
  tolerate(selector: string): Promise<void>;
  /** Any event of that type on the element (the editor host's 'cm-save'). */
  event(selector: string, type: string): Promise<void>;
  /** Types into a fake editor (its host selector). */
  editorType(host: string, text: string): Promise<void>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<void>;
  resize(): Promise<void>;
  /** An event of the Lens webview ('dom-ready'). */
  webviewEvent(name: string): Promise<void>;
  dialogSubmit(): Promise<void>;
  dialogCancel(): Promise<void>;
  // The globals the rest of the page calls
  knOpenImpact(folder: string, against?: string, ref?: string): Promise<void>;
  knOpenFileSymbols(folder: string, rel: string): Promise<void>;
  knOpenSearch(folder: string, query: string): Promise<void>;
  knIsAttached(folder: string): Promise<void>;
  knImpactButtonHtml(): Promise<void>;
  knGitMenuItems(kind: 'uncommitted' | 'commit' | 'other', commitHash?: string, folder?: string): Promise<void>;
  menuClick(label: string): Promise<void>;
  knInstallAgents(): Promise<void>;
  settle(): Promise<void>;
  snap(label: string): void;
}

export interface Scenario {
  variant?: ProjectVariant;
  run(d: Driver): Promise<void>;
}

const flush = async (d: Driver) => { await d.settle(); await d.settle(); };

/** The tab open on the full project, all folders indexed. */
async function ready(d: Driver, view?: string, status: unknown = fullStatus()): Promise<void> {
  d.status(status);
  await d.open();
  await flush(d);
  if (view) { await d.click(`[data-kn-view="${view}"]`); await flush(d); }
}

const VIEW_IDS = ['overview', 'search', 'trace', 'impact', 'query', 'adr', 'coverage', 'compare', 'lens', 'settings'];

const searchFor = async (d: Driver, query: string) => {
  await d.input('[data-kn-field="query"]', query);
  await d.submit('[data-kn-form]');
  await flush(d);
};

export const SCENARIOS: Record<string, Scenario> = {
  // --- Before the tab is usable ---
  'gate-loading-then-ready': {
    async run(d) {
      d.status(fullStatus());
      d.hold('getKnowledgeStatus');
      await d.open();
      d.snap('loading');
      d.release('getKnowledgeStatus', fullStatus());
      await flush(d);
      d.snap('ready');
    },
  },
  'gate-no-cbm-setup': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.snap('setup');
      await d.click('[data-kn-act="releases"]');
      d.snap('releases');
      await d.click('[data-kn-act="pick-binary"]');
      d.snap('pick-canceled');
    },
  },
  'gate-no-cbm-cannot-download': {
    async run(d) {
      d.status(noBinaryStatus({ canDownload: false, releasePage: undefined }));
      await d.open();
      await flush(d);
      d.snap('setup');
      await d.click('[data-kn-act="releases"]');
      d.snap('releases');
    },
  },
  'gate-download-ok': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.hold('knowledgeDownloadBinary');
      await d.click('[data-kn-act="download"]');
      d.status(noBinaryStatus({ download: { step: 'download', error: null } }));
      d.snap('clicked');
      await d.tick(100);
      await flush(d);
      d.snap('downloading');
      d.status(noBinaryStatus({ download: { step: 'install', error: null } }));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('installing');
      d.status(fullStatus());
      d.release('knowledgeDownloadBinary', { ok: true });
      await flush(d);
      d.snap('installed');
    },
  },
  'gate-download-error': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.hold('knowledgeDownloadBinary');
      await d.click('[data-kn-act="download"]');
      await d.tick(100);
      await flush(d);
      d.status(noBinaryStatus({ download: { step: 'verify', error: 'The checksum of the download is wrong' } }));
      d.release('knowledgeDownloadBinary', { error: 'The checksum of the download is wrong' });
      await flush(d);
      d.snap('failed');
    },
  },
  'gate-too-old': {
    async run(d) {
      d.status(noBinaryStatus({ found: { path: '/opt/cbm/codebase-memory-mcp', version: '0.11.0', source: 'installed', ok: false } }));
      await d.open();
      await flush(d);
      d.snap('too-old');
      d.answer('knowledgePickBinary', { path: '/opt/other/cbm' });
      d.status(fullStatus());
      await d.click('[data-kn-act="pick-binary"]');
      await flush(d);
      d.snap('picked');
    },
  },
  'gate-pick-binary-error': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.answer('knowledgePickBinary', { error: 'This is not an executable file' });
      await d.click('[data-kn-act="pick-binary"]');
      d.snap('alert');
    },
  },
  'gate-status-error-restart': {
    async run(d) {
      d.answer('getKnowledgeStatus', { error: 'The program could not start' });
      await d.open();
      await flush(d);
      d.snap('error');
      await d.click('[data-kn-act="restart"]');
      await flush(d);
      d.snap('still-error');
      d.answer('getKnowledgeStatus', fullStatus());
      await d.click('[data-kn-act="restart"]');
      await flush(d);
      d.snap('recovered');
    },
  },
  'gate-client-halted': {
    async run(d) {
      d.status({ ...fullStatus(), client: { running: false, halted: true, error: 'It stopped 3 times in a minute' } });
      await d.open();
      await flush(d);
      d.snap('halted');
      d.status(fullStatus());
      await d.click('[data-kn-act="restart"]');
      await flush(d);
      d.snap('restarted');
    },
  },
  'gate-no-folders-attach': {
    variant: 'empty',
    async run(d) {
      d.status({ binary: { ...BINARY }, client: {}, settings: { ...SETTINGS }, agents: {}, folders: [] });
      await d.open();
      await flush(d);
      d.snap('no-folders');
      await d.click('[data-kn-act="attach"]');
      d.snap('attach');
    },
  },
  'gate-folder-not-indexed': {
    async run(d) {
      d.status({ ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place' }), folderStatus(API, { mode: 'in-place' }), folderStatus(WORKTREE, { mode: 'worktree', sourcePath: APP, branch: 'feature/cart' })] });
      await d.open();
      await flush(d);
      d.snap('not-indexed');
      await d.change('select[data-kn-field="mode"]', 'fast');
      d.status({ ...fullStatus(), folders: (fullStatus().folders as Json[]).map(f => (f.path === APP ? { ...f, job: { state: 'running', kind: 'index' }, indexed: false, index: null } : f)) });
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('index-fast');
    },
  },
  'gate-index-failed-job': {
    variant: 'single',
    async run(d) {
      d.status({ ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place', job: { state: 'failed', kind: 'index', error: 'The disk is full' } })] });
      await d.open();
      await flush(d);
      d.snap('failed');
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('index-default-mode');
    },
  },
  'gate-index-all': {
    async run(d) {
      d.status({ ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place' }), folderStatus(API, { mode: 'in-place' })] });
      await d.open();
      await flush(d);
      await d.change('select[data-kn-field="mode"]', 'moderate');
      await d.click('[data-kn-act="index-all"]');
      await flush(d);
      d.snap('index-all');
      d.answer('knowledgeIndexAll', { error: 'Another indexing is running' });
      await d.click('[data-kn-act="index-all"]');
      await flush(d);
      d.snap('index-all-error');
    },
  },
  'gate-index-error-alert': {
    variant: 'single',
    async run(d) {
      d.status(freshStatus());
      await d.open();
      await flush(d);
      d.answer('knowledgeIndex', { error: 'Indexing is already running' });
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('alert');
    },
  },
  'gate-first-indexing-busy': {
    variant: 'single',
    async run(d) {
      const busy = { ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place', job: { state: 'running', kind: 'index' } })] };
      d.status(busy);
      await d.open();
      await flush(d);
      d.snap('busy');
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, 'work-demo', 300, 90, { mode: 'project' }), indexedFolder(APP, 'work-demo-app', 1200, 1, { mode: 'in-place' })] });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('indexed');
    },
  },
  'gate-project-folder-only': {
    variant: 'bare',
    async run(d) {
      d.status(freshStatus('bare'));
      await d.open();
      await flush(d);
      d.snap('not-indexed');
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, 'work-demo', 300, 3, { mode: 'project' })] });
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('indexed');
      await d.click('[data-kn-view="settings"]');
      await flush(d);
      d.snap('settings');
    },
  },

  // --- The tab, its bar and its folders ---
  'overview-ready': {
    async run(d) {
      await ready(d);
      d.snap('overview');
      await d.click('[data-kn-act="cycles"]');
      d.snap('looking-for-cycles');
      await flush(d);
      d.snap('cycles');
      await d.click('[data-kn-qn="work-demo-app.src.a.ping"]');
      await flush(d);
      d.snap('cycle-symbol');
    },
  },
  'overview-cycles-none-and-error': {
    async run(d) {
      d.tool('get_architecture', (args: Json) => ((args.aspects as string[])[0] === 'cycles' ? { cycles: [], cycles_total: 0 } : ARCHITECTURE));
      await ready(d);
      await d.click('[data-kn-act="cycles"]');
      await flush(d);
      d.snap('no-cycles');
      d.tool('get_architecture', (args: Json) => ((args.aspects as string[])[0] === 'cycles' ? { error: 'The cycle search timed out' } : ARCHITECTURE));
      await d.click('[data-kn-act="cycles"]');
      await flush(d);
      d.snap('cycles-error');
    },
  },
  'overview-architecture-error': {
    async run(d) {
      d.tool('get_architecture', { error: 'The index is busy' });
      await ready(d);
      d.snap('error');
    },
  },
  'overview-schema-error-only': {
    async run(d) {
      d.tool('get_graph_schema', { error: 'No schema yet' });
      await ready(d);
      d.snap('schema-error');
    },
  },
  'overview-show-symbol': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-section="hotspots"] [data-kn-row="0"]');
      await flush(d);
      d.snap('symbol-panel');
      await d.click('[data-kn-act="close-symbol"]');
      await flush(d);
      d.snap('closed');
    },
  },
  'overview-open-in-files': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-section="entry_points"] [data-kn-row="1"]');
      await flush(d);
      await d.click('[data-kn-act="open-symbol"]');
      await flush(d);
      d.snap('opened-in-files');
    },
  },
  'overview-open-in-files-late-editor': {
    async run(d) {
      d.editorAppears('late');
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'parse');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-result="0"]');
      await flush(d);
      await d.click('[data-kn-act="open-symbol"]');
      await d.tick(600);
      await flush(d);
      d.snap('late-editor');
    },
  },
  'overview-open-in-files-never': {
    async run(d) {
      d.editorAppears('never');
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'parse');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-result="0"]');
      await flush(d);
      await d.click('[data-kn-act="open-symbol"]');
      await d.tick(4500);
      await flush(d);
      d.snap('never-appears');
    },
  },
  'overview-refresh-and-reindex': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-act="reindex"]');
      await flush(d);
      d.snap('refresh');
      d.status(withFolder(fullStatus(), APP, f => ({ ...f, job: { state: 'running', kind: 'refresh' } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('refreshing');
      await d.click('.kn-folder-card[data-kn-folder="/work/demo-api"] [data-kn-act="index-folder"]');
      await flush(d);
      d.snap('card-refresh');
    },
  },
  'folder-switch': {
    async run(d) {
      await ready(d);
      d.snap('app');
      await d.change('.kn-folder-select', API);
      await flush(d);
      d.snap('api-by-select');
      await d.click(`.kn-folder-card[data-kn-folder="${WORKTREE}"]`);
      await flush(d);
      d.snap('worktree-by-card');
      await d.click(`.kn-folder-card[data-kn-folder="${ROOT}"]`);
      await flush(d);
      d.snap('project-folder');
    },
  },
  'folder-switch-keeps-views': {
    async run(d) {
      await ready(d, 'search');
      await searchFor(d, 'parse');
      d.snap('app-results');
      await d.change('.kn-folder-select', API);
      await flush(d);
      d.snap('api-empty-search');
      await d.change('.kn-folder-select', APP);
      await flush(d);
      d.snap('app-results-kept');
    },
  },
  'single-folder': {
    variant: 'single',
    async run(d) {
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, 'work-demo', 300, 90, { mode: 'project' }), indexedFolder(APP, 'work-demo-app', 1200, 5, { mode: 'in-place' })] });
      await d.open();
      await flush(d);
      d.snap('overview');
      await d.click('[data-kn-view="settings"]');
      await flush(d);
      d.snap('settings');
    },
  },
  'views-tour': {
    async run(d) {
      await ready(d);
      for (const view of VIEW_IDS) {
        await d.click(`[data-kn-view="${view}"]`);
        await flush(d);
        d.snap(view);
      }
      await d.click('[data-kn-view="overview"]');
      await flush(d);
      d.snap('back-to-overview');
    },
  },
  'tab-redrawn-keeps-state': {
    async run(d) {
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      await flush(d);
      d.snap('before');
      await d.redraw();
      await flush(d);
      d.snap('after-redraw');
      await d.showTab('overview');
      d.snap('other-tab');
    },
  },
  'subnav-scrolled-and-same-view-click': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-view="overview"]');
      d.snap('same-view-click');
      await d.click('[data-kn-view="query"]');
      await flush(d);
      d.snap('query');
    },
  },

  // --- Search ---
  'search-symbols': {
    async run(d) {
      await ready(d, 'search');
      d.snap('empty');
      await searchFor(d, 'parse config');
      d.snap('results');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
    },
  },
  'search-symbols-options': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'settings');
      await d.change('[data-kn-field="label"]', 'Function');
      await d.toggle('[data-kn-field="meaning"]');
      await d.input('[data-kn-field="namePattern"]', '^read');
      await d.input('[data-kn-field="filePattern"]', 'src/**/*.ts');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('with-options');
    },
  },
  'search-semantic-results': {
    async run(d) {
      d.tool('search_graph', (args: Json) => ({ ...SEARCH_PAGE_1, ...(args.semantic_query ? { semantic: SEMANTIC } : {}) }));
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'read settings');
      await d.toggle('[data-kn-field="meaning"]');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('semantic');
      await d.click('[data-kn-result="s0"]');
      await flush(d);
      d.snap('semantic-symbol');
    },
  },
  'search-code': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'parse_config');
      await d.click('[data-kn-kind="code"]');
      await flush(d);
      d.snap('code-mode-ran-at-once');
      await d.toggle('[data-kn-field="regex"]');
      await d.input('[data-kn-field="filePattern"]', 'src/*.ts');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('regex-and-files');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
      await d.click('[data-kn-raw="0"]');
      await flush(d);
      d.snap('raw-opened-in-files');
    },
  },
  'search-code-then-symbols': {
    async run(d) {
      await ready(d, 'search');
      await d.click('[data-kn-kind="code"]');
      await d.click('[data-kn-kind="code"]');
      d.snap('code-empty');
      await d.click('[data-kn-kind="symbols"]');
      await flush(d);
      d.snap('symbols-empty');
    },
  },
  'search-nothing-and-errors': {
    async run(d) {
      d.tool('search_graph', (args: Json) => (args.query === 'bad' ? { error: 'The search could not run' } : { cols: SEARCH_COLS, rows: [], total: 0, has_more: false }));
      await ready(d, 'search');
      await searchFor(d, 'zzz');
      d.snap('nothing');
      await searchFor(d, 'bad');
      d.snap('error');
      await d.input('[data-kn-field="query"]', '   ');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('blank-query-clears');
    },
  },
  'search-code-nothing': {
    async run(d) {
      d.tool('search_code', { cols: ['qn', 'name', 'label', 'file', 'lines'], rows: [], raw_matches: { cols: ['file', 'line', 'content'], rows: [] }, total_results: 0, total_grep_matches: 0, has_more: false });
      await ready(d, 'search');
      await d.click('[data-kn-kind="code"]');
      await searchFor(d, 'nothing here');
      d.snap('nothing');
    },
  },
  'symbol-panel': {
    async run(d) {
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      d.snap('loading');
      await flush(d);
      d.snap('symbol');
      await d.click('[data-kn-name="run"]');
      await flush(d);
      d.snap('caller-symbol');
      await d.click('[data-kn-outline="1"]');
      await flush(d);
      d.snap('outline-symbol');
      await d.click('[data-kn-act="trace-symbol"]');
      await flush(d);
      d.snap('traced');
    },
  },
  'symbol-panel-states': {
    async run(d) {
      d.tool('get_code_snippet', (args: Json) => (args.qualified_name === 'work-demo-app.src.config.parse_config' ? AMBIGUOUS : args.qualified_name === 'work-demo-app.src.config.ConfigLoader' ? { error: 'The symbol is gone' } : { ...SNIPPET, source_mode: 'outline', caller_names: [], callee_names: [] }));
      d.tool('get_file_outline', { error: 'No outline' });
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      await flush(d);
      d.snap('ambiguous');
      await d.click('[data-kn-symbol] [data-kn-result="1"]');
      await flush(d);
      d.snap('picked-from-ambiguous');
      await d.click('[data-kn-result="1"]');
      await flush(d);
      d.snap('error');
      await d.click('[data-kn-result="2"]');
      await flush(d);
      d.snap('outline-source-and-no-outline');
      await d.click('[data-kn-act="close-symbol"]');
      await flush(d);
      d.snap('closed');
    },
  },
  'symbol-panel-out-of-folder-file': {
    async run(d) {
      d.tool('get_code_snippet', { ...SNIPPET, file_path: '/elsewhere/other.ts' });
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      await flush(d);
      d.snap('symbol');
      await d.click('[data-kn-act="open-symbol"]');
      await flush(d);
      d.snap('open-refused');
    },
  },

  // --- Trace ---
  'trace-graph': {
    async run(d) {
      await ready(d, 'trace');
      d.snap('empty');
      await d.input('[data-kn-field="name"]', 'work-demo-app.src.config.parse_config');
      await d.submit('[data-kn-form]');
      d.snap('tracing');
      await flush(d);
      d.snap('graph');
      await d.click('[data-kn-node="c/work-demo-app.src.main.run"]');
      await flush(d);
      d.snap('expanded-caller');
      await d.click('[data-kn-node="e/work-demo-app.src.io.readFile"]');
      await flush(d);
      d.snap('expanded-callee-empty');
      await d.click('[data-kn-node="c/work-demo-app.src.load.load"]');
      await flush(d);
      d.snap('selected-load');
      await d.click('[data-kn-act="node-code"]');
      await flush(d);
      d.snap('read-code');
    },
  },
  'trace-graph-node-bar': {
    async run(d) {
      await ready(d, 'trace');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-node="root"]');
      d.snap('root-selected');
      await d.click('[data-kn-node="c/work-demo-app.src.load.load"]');
      d.snap('caller-selected');
      await d.click('[data-kn-act="node-trace"]');
      await flush(d);
      d.snap('trace-from-here');
    },
  },
  'trace-list-options': {
    async run(d) {
      await ready(d, 'trace');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-show="list"]');
      await flush(d);
      d.snap('list-ran-at-once');
      await d.change('[data-kn-field="direction"]', 'inbound');
      await d.change('[data-kn-field="mode"]', 'data_flow');
      await d.input('[data-kn-field="depth"]', '5');
      await d.toggle('[data-kn-field="tests"]');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('inbound-data-flow');
      await d.change('[data-kn-field="direction"]', 'outbound');
      await d.input('[data-kn-field="depth"]', '99');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('outbound-depth-capped');
      await d.click('[data-kn-trace="e0"]');
      await flush(d);
      d.snap('list-item-opens-symbol');
    },
  },
  'trace-ambiguous-error-and-blank': {
    async run(d) {
      d.tool('trace_path', (args: Json) => (args.function_name === 'parse' ? AMBIGUOUS : args.function_name === 'boom' ? { error: 'The trace failed' } : TRACE));
      await ready(d, 'trace');
      await d.input('[data-kn-field="name"]', 'boom');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('error');
      await d.input('[data-kn-field="name"]', 'parse');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('ambiguous');
      await d.click('[data-kn-result="a1"]');
      await flush(d);
      d.snap('picked');
      await d.input('[data-kn-field="name"]', '  ');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('blank-name-draws-the-last-graph');
    },
  },
  'trace-raw-answer-in-list': {
    async run(d) {
      d.tool('trace_path', TRACE_NOTHING);
      await ready(d, 'trace');
      await d.click('[data-kn-show="list"]');
      await d.input('[data-kn-field="name"]', 'lonely');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('raw');
    },
  },
  'trace-show-switch': {
    async run(d) {
      await ready(d, 'trace');
      await d.click('[data-kn-show="list"]');
      d.snap('list-no-name');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.click('[data-kn-show="graph"]');
      await flush(d);
      d.snap('typed-name-not-read-by-the-switch');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('graph-ran');
      await d.click('[data-kn-show="list"]');
      await flush(d);
      d.snap('list-ran-from-graph');
      await d.click('[data-kn-show="list"]');
      d.snap('same-click');
    },
  },
  'trace-import-traces': {
    async run(d) {
      await ready(d, 'trace');
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('imported');
      d.answer('knowledgeImportTracesFile', { sent: 1, skipped: 0, label: 'one-run' });
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('imported-one');
      d.answer('knowledgeImportTracesFile', { canceled: true });
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('canceled');
      d.answer('knowledgeImportTracesFile', { error: 'The file is not JSON' });
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('error');
    },
  },

  // --- Impact ---
  'impact-uncommitted': {
    async run(d) {
      await ready(d, 'impact');
      d.snap('empty');
      await d.submit('[data-kn-form]');
      d.snap('reading');
      await flush(d);
      d.snap('result');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
      await d.click('[data-kn-file="1"]');
      await flush(d);
      d.snap('file-opened');
      await d.open();
      await flush(d);
      d.snap('back-in-the-tab');
      await d.click('[data-kn-impact="0"]');
      await flush(d);
      d.snap('symbol');
    },
  },
  'impact-options': {
    async run(d) {
      await ready(d, 'impact');
      await d.change('[data-kn-field="against"]', 'branch');
      d.snap('branch-form');
      await d.input('[data-kn-field="ref"]', 'main');
      await d.input('[data-kn-field="depth"]', '4');
      await d.toggle('[data-kn-field="fixpoint"]');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('branch');
      await d.change('[data-kn-field="against"]', 'since');
      await d.input('[data-kn-field="ref"]', 'v1.2.0');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('since');
      await d.click('[data-kn-scope="files"]');
      await flush(d);
      d.snap('files-only');
      await d.click('[data-kn-scope="tests"]');
      await flush(d);
      d.snap('tests');
    },
  },
  'impact-none-and-error': {
    async run(d) {
      d.tool('detect_changes', IMPACT_NONE);
      await ready(d, 'impact');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('none');
      d.tool('detect_changes', { error: 'Not a git repository' });
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('error');
    },
  },
  'impact-ask-agent': {
    async run(d) {
      await ready(d, 'impact');
      await d.change('[data-kn-field="against"]', 'branch');
      await d.input('[data-kn-field="ref"]', 'develop');
      await d.click('[data-kn-act="ask-agent"]');
      d.snap('dialog');
      await d.input('[data-kn-field="change"]', 'the cart rewrite');
      await d.dialogSubmit();
      await flush(d);
      d.snap('started');
    },
  },

  // --- Query ---
  'query-run-textarea': {
    async run(d) {
      await ready(d, 'query');
      d.snap('empty');
      await d.click('[data-kn-act="run"]');
      d.snap('running');
      await flush(d);
      d.snap('result');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
      await d.input('[data-kn-editor] textarea', 'MATCH (n) RETURN n LIMIT 3');
      await d.keydown('[data-kn-editor] textarea', 'Enter', { metaKey: true });
      await flush(d);
      d.snap('run-by-keyboard');
    },
  },
  'query-examples-graph-and-chips': {
    async run(d) {
      await ready(d, 'query');
      await d.change('[data-kn-field="example"]', 'e2');
      d.snap('example-picked');
      await d.click('[data-kn-insert=":Function"]');
      d.snap('chip-inserted');
      await d.click('[data-kn-graph="missed"]');
      await flush(d);
      d.snap('gaps-graph');
      await d.click('[data-kn-graph="code"]');
      await flush(d);
      d.snap('code-graph');
    },
  },
  'query-schema-loads-late': {
    async run(d) {
      await ready(d, 'query');
      d.snap('query-with-chips-from-overview');
    },
  },
  'query-error-and-empty': {
    async run(d) {
      d.tool('query_graph', { error: 'Syntax error near RETURN' });
      await ready(d, 'query');
      await d.click('[data-kn-act="run"]');
      await flush(d);
      d.snap('error');
      d.tool('query_graph', { columns: ['name'], rows: [], total: 0 });
      await d.click('[data-kn-act="run"]');
      await flush(d);
      d.snap('no-rows');
      await d.input('[data-kn-editor] textarea', '   ');
      await d.click('[data-kn-act="run"]');
      await flush(d);
      d.snap('blank');
    },
  },
  'query-save-and-forget': {
    async run(d) {
      await ready(d, 'query');
      await d.click('[data-kn-act="save"]');
      d.snap('naming');
      await d.input('[data-kn-field="save-name"]', 'Mine');
      await d.click('[data-kn-act="save-ok"]');
      await flush(d);
      d.snap('saved');
      await d.change('[data-kn-field="example"]', 's0');
      await d.click('[data-kn-act="forget"]');
      await flush(d);
      d.snap('forgotten');
      await d.click('[data-kn-act="save"]');
      await d.click('[data-kn-act="save-cancel"]');
      d.snap('cancelled');
      await d.click('[data-kn-act="save"]');
      await d.click('[data-kn-act="save-ok"]');
      await flush(d);
      d.snap('saved-with-default-name');
      d.answer('setKnowledgeSettings', { error: 'The settings file is read-only' });
      await d.click('[data-kn-act="save"]');
      await d.click('[data-kn-act="save-ok"]');
      await flush(d);
      d.snap('save-error');
    },
  },
  'query-saved-queries-listed': {
    async run(d) {
      const status = fullStatus();
      (status.settings as Json).savedQueries = [{ name: 'Callers of <main>', query: 'MATCH (a)-[:CALLS]->(b) RETURN a.name' }, { name: 'Routes', query: 'MATCH (r:Route) RETURN r.name' }];
      await ready(d, 'query', status);
      await d.change('[data-kn-field="example"]', 's1');
      d.snap('saved-picked');
      await d.click('[data-kn-act="forget"]');
      await flush(d);
      d.snap('forgot-one');
      await d.change('[data-kn-field="example"]', 'e1');
      await d.click('[data-kn-act="forget"]');
      d.snap('forget-ignored-for-an-example');
    },
  },
  'query-editor': {
    async run(d) {
      d.editors(true);
      await ready(d, 'query');
      d.snap('with-editor');
      await d.editorType('[data-kn-editor]', 'MATCH (n:Class) RETURN n.name');
      await d.keydown('[data-kn-editor] .fake-editor', 'Enter', { ctrlKey: true });
      await flush(d);
      d.snap('run');
      await d.change('[data-kn-field="example"]', 'e0');
      await d.click('[data-kn-insert="[:CALLS]"]');
      d.snap('picked-and-inserted');
    },
  },

  // --- ADR ---
  'adr-read-and-edit': {
    async run(d) {
      await ready(d, 'adr');
      d.snap('loaded');
      await d.click('[data-kn-act="edit"]');
      d.snap('editing');
      await d.input('[data-kn-field="draft"]', 'A new decision <b>record</b>\n');
      d.snap('typed');
      await d.click('[data-kn-act="save"]');
      await flush(d);
      d.snap('saved');
      await d.click('[data-kn-act="edit"]');
      await d.click('[data-kn-act="cancel"]');
      d.snap('cancelled');
    },
  },
  'adr-empty-and-template': {
    async run(d) {
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? { headings: [], total_lines: 0 } : { content: '' }));
      await ready(d, 'adr');
      d.snap('empty');
      await d.click('[data-kn-act="start"]');
      d.snap('template');
      await d.click('[data-kn-act="save"]');
      await flush(d);
      d.snap('saved-template');
    },
  },
  'adr-too-long-and-save-error': {
    async run(d) {
      await ready(d, 'adr');
      await d.click('[data-kn-act="edit"]');
      await d.input('[data-kn-field="draft"]', 'x'.repeat(8001));
      d.snap('too-long');
      await d.input('[data-kn-field="draft"]', 'é'.repeat(100));
      d.snap('multibyte');
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'update' ? { error: 'The record is locked' } : opts.mode === 'outline' ? ADR_OUTLINE : { content: ADR_TEXT }));
      await d.tolerate('[data-kn-act="save"]');
      await d.click('[data-kn-act="save"]');
      await flush(d);
      d.snap('save-error');
    },
  },
  'adr-error': {
    async run(d) {
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? { error: 'No outline' } : { error: 'The record could not be read' }));
      await ready(d, 'adr');
      d.snap('error');
    },
  },
  'adr-no-outline': {
    async run(d) {
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? { error: 'No outline' } : { content: ADR_TEXT }));
      await ready(d, 'adr');
      d.snap('no-toc');
    },
  },
  'adr-editor': {
    async run(d) {
      d.editors(true);
      await ready(d, 'adr');
      await d.click('[data-kn-act="edit"]');
      d.snap('editing-in-editor');
      await d.editorType('.kn-adr-editor', '# Decisions\n\nLonger text.\n');
      d.snap('typed');
      await d.event('.kn-adr-editor', 'cm-save');
      await flush(d);
      d.snap('saved-by-keyboard');
    },
  },
  'adr-changed-from-outside': {
    async run(d) {
      await ready(d, 'adr');
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? ADR_OUTLINE : { content: '# Decisions\n\nNew text.\n' }));
      await d.emit('onKnowledgeChanged', { projectId: 'p1', folderPath: APP, reason: 'adr' });
      await d.tick(250);
      await flush(d);
      d.snap('after-adr-change');
    },
  },

  // --- Coverage ---
  'coverage-ready': {
    async run(d) {
      d.tool('index_status', GAPS);
      await ready(d, 'coverage');
      d.snap('coverage');
      await d.click('[data-kn-gap="Read in part"][data-kn-i="1"]');
      await flush(d);
      d.snap('gap-opened');
      await d.open();
      await flush(d);
      await d.click('[data-kn-gap="Could not read"][data-kn-i="0"]');
      await flush(d);
      d.snap('unreadable-opened');
    },
  },
  'coverage-check-files': {
    async run(d) {
      await ready(d, 'coverage');
      await d.input('[data-kn-field="paths"]', 'src/a.ts, src/gen/big.ts\nsrc/routes/');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('checked');
      await d.input('[data-kn-field="paths"]', ' , ');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('nothing-to-check');
      d.tool('check_index_coverage', { error: 'The path is outside the folder' });
      await d.input('[data-kn-field="paths"]', '../x.ts');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('check-error');
    },
  },
  'coverage-modules-and-inner': {
    async run(d) {
      await ready(d, 'coverage');
      d.snap('with-modules');
      await d.click('[data-kn-module-attach="0"]');
      await flush(d);
      d.snap('attached');
      d.answer('attachProjectFolder', { error: 'That folder is already attached' });
      d.answer('knowledgeModules', MODULES);
      await d.click('[data-kn-module-attach="0"]');
      await flush(d);
      d.snap('attach-error');
      await d.click('[data-kn-inner-delete="0"]');
      await flush(d);
      d.snap('inner-deleted');
      d.answer('knowledgeDeleteInnerGraph', { error: 'The graph is in use' });
      await d.click('[data-kn-inner-delete="0"]');
      await flush(d);
      d.snap('inner-delete-error');
    },
  },
  'coverage-clean-and-errors': {
    async run(d) {
      d.tool('index_status', GAPS_CLEAN);
      d.answer('knowledgeModules', { modules: [], limited: false });
      await ready(d, 'coverage');
      d.snap('clean');
      d.tool('index_status', { error: 'The index is busy' });
      d.answer('knowledgeModules', { error: 'The folder could not be searched' });
      await d.click('[data-kn-view="overview"]');
      await d.change('.kn-folder-select', API);
      await flush(d);
      await d.click('[data-kn-view="coverage"]');
      await flush(d);
      d.snap('errors');
    },
  },
  'coverage-ignore-rules': {
    async run(d) {
      await ready(d, 'coverage');
      d.answer('readProjectFile', { error: 'ENOENT' });
      await d.click('[data-kn-act="ignore"]');
      await flush(d);
      d.snap('created-and-opened');
      await d.open();
      await flush(d);
      d.answer('createProjectEntry', { error: 'Permission denied' });
      await d.click('[data-kn-act="ignore"]');
      await flush(d);
      d.snap('create-error-alert');
      d.answer('createProjectEntry', { error: 'The entry already exists' });
      await d.click('[data-kn-act="ignore"]');
      await flush(d);
      d.snap('exists-opened');
    },
  },
  'coverage-reloads-after-reindex': {
    async run(d) {
      await ready(d, 'coverage');
      d.status(withFolder(fullStatus(), APP, f => ({ ...f, index: { ...(f.index as Json), indexed_at: ago(1) } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('generation-changed');
    },
  },

  // --- Compare ---
  'compare-two-folders': {
    async run(d) {
      await ready(d, 'compare');
      d.snap('pick');
      await d.change('[data-kn-field="base"]', ROOT);
      await d.change('[data-kn-field="target"]', WORKTREE);
      await d.submit('[data-kn-form]');
      d.snap('comparing');
      await flush(d);
      d.snap('result');
      await d.change('[data-kn-field="target"]', ROOT);
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('same-folder-ignored');
    },
  },
  'compare-error-and-needs-two': {
    async run(d) {
      d.answer('knowledgeCompare', { error: 'One of the graphs is being rebuilt' });
      await ready(d, 'compare');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('error');
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, 'work-demo', 300, 90, { mode: 'project' }), folderStatus(APP, { mode: 'in-place' })] });
      await d.click('[data-kn-view="overview"]');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      await d.click('[data-kn-view="compare"]');
      await flush(d);
      d.snap('needs-two');
    },
  },

  // --- Lens ---
  'lens-reachable': {
    async run(d) {
      await ready(d, 'lens');
      d.snap('lens-on');
      await d.webviewEvent('dom-ready');
      d.snap('dom-ready');
      await d.tick(1500);
      d.snap('after-1500ms');
      await d.theme({ accent: '#33ccaa' });
      d.snap('accent-changed');
      await d.theme({ name: 'midnight' });
      d.snap('dark-theme');
      await d.theme({ name: 'light' });
      d.snap('light-theme');
      await d.click('[data-kn-act="reload"]');
      await d.click('[data-kn-act="browser"]');
      d.snap('reload-and-browser');
    },
  },
  'lens-show-hide': {
    async run(d) {
      await ready(d, 'lens');
      await d.webviewEvent('dom-ready');
      d.snap('shown');
      await d.click('[data-kn-view="overview"]');
      await flush(d);
      d.snap('view-switched-before-timer');
      await d.tick(300);
      d.snap('hidden-after-timer');
      await d.click('[data-kn-view="lens"]');
      await flush(d);
      d.snap('back-same-webview');
      await d.showTab('overview');
      await d.resize();
      d.snap('other-tab-hidden-on-resize');
      await d.open();
      await flush(d);
      d.snap('tab-reopened');
      d.slot({ left: 10, top: 10, width: 1, height: 1 });
      await d.tick(300);
      d.snap('slot-too-small');
      d.slot({ left: 50, top: 120, width: 700, height: 400 });
      await d.tick(300);
      d.snap('slot-moved-no-timer-left');
      await d.resize();
      d.snap('slot-moved-shown-by-resize');
    },
  },
  'lens-other-folder-reloads': {
    async run(d) {
      await ready(d, 'lens');
      d.snap('app');
      d.answer('knowledgeLens', { ...LENS, port: 9750, url: 'http://127.0.0.1:9750/?project=demo-api', project: 'demo-api' });
      await d.change('.kn-folder-select', API);
      await flush(d);
      d.snap('api-new-src');
    },
  },
  'lens-off-and-enable': {
    async run(d) {
      d.answer('knowledgeLens', { ...LENS, enabled: false });
      await ready(d, 'lens');
      d.snap('off');
      d.answer('knowledgeLens', LENS);
      await d.click('[data-kn-act="enable"]');
      await flush(d);
      d.snap('enabled');
    },
  },
  'lens-enable-error': {
    async run(d) {
      d.answer('knowledgeLens', { ...LENS, enabled: false });
      d.answer('setKnowledgeConfig', { error: 'The setting could not be saved' });
      await ready(d, 'lens');
      await d.tolerate('[data-kn-act="enable"]');
      await d.click('[data-kn-act="enable"]');
      await flush(d);
      d.snap('enable-error');
    },
  },
  'lens-unreachable-and-error': {
    async run(d) {
      d.answer('knowledgeLens', { ...LENS, reachable: false });
      await ready(d, 'lens');
      d.snap('unreachable');
      d.answer('knowledgeLens', { error: 'The daemon does not answer' });
      await d.click('[data-kn-act="retry"]');
      await flush(d);
      d.snap('error');
      d.answer('knowledgeLens', { ...LENS, project: null });
      await d.click('[data-kn-act="retry"]');
      await flush(d);
      d.snap('not-indexed-project');
    },
  },

  // --- Settings ---
  'settings-switches-and-selects': {
    async run(d) {
      await ready(d, 'settings');
      d.snap('settings');
      await d.toggle('#kn-set-enabled');
      d.snap('enabled-off');
      await d.toggle('#kn-set-refresh');
      await d.toggle('#kn-set-cross');
      await d.change('#kn-set-profile', 'scout');
      await d.change('#kn-set-mode', 'fast');
      await flush(d);
      d.snap('after-mode');
      await d.tick(1600);
      d.snap('saved-mark-gone');
    },
  },
  'settings-save-error': {
    async run(d) {
      await ready(d, 'settings');
      d.answer('setKnowledgeSettings', { error: 'The settings file is read-only' });
      await d.toggle('#kn-set-enabled');
      await flush(d);
      d.snap('error');
    },
  },
  'settings-folders-and-actions': {
    async run(d) {
      await ready(d, 'settings');
      await d.toggle(`.kn-set-folder[data-kn-folder="${APP}"] [data-kn-share]`);
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="index-folder"]`);
      await flush(d);
      d.snap('folder-actions');
      await d.click('.kn-settings [data-kn-act="index-all"]');
      await flush(d);
      await d.click('[data-kn-act="link"]');
      await flush(d);
      d.snap('linked');
      d.answer('knowledgeLinkCrossRepo', { error: 'Needs two graphs' });
      await d.click('[data-kn-act="link"]');
      await flush(d);
      d.snap('link-error');
      await d.click('.kn-settings [data-kn-act="pick-binary"]');
      await d.click('.kn-settings [data-kn-act="restart"]');
      await flush(d);
      d.snap('restarted');
    },
  },
  'settings-ignore-rules': {
    async run(d) {
      await ready(d, 'settings');
      d.answer('readProjectFile', { content: 'node_modules\n' });
      await d.click(`.kn-set-folder[data-kn-folder="${APP}"] [data-kn-act="ignore"]`);
      await flush(d);
      d.snap('existing-ignore-opened');
      await d.open();
      await flush(d);
      d.answer('readProjectFile', { error: 'ENOENT' });
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="ignore"]`);
      await flush(d);
      d.snap('created-and-opened');
    },
  },
  'settings-binary-rows': {
    async run(d) {
      const status = fullStatus();
      status.binary = { ...BINARY, found: { ...BINARY.found, source: 'settings', path: '/opt/mine/cbm' }, latest: '0.13.0', updateAvailable: true };
      await ready(d, 'settings', status);
      d.snap('chosen-binary-and-update');
      await d.click('[data-kn-act="clear-binary"]');
      await flush(d);
      d.snap('cleared');
      await d.click('.kn-settings [data-kn-act="releases"]');
      d.snap('release-notes');
      for (const source of ['override', 'installed', 'other']) {
        d.status({ ...fullStatus(), binary: { ...BINARY, found: { ...BINARY.found, source }, releasePage: undefined } });
        await d.emit('onKnowledgeChanged', { projectId: 'p1' });
        await d.tick(250);
        await flush(d);
        d.snap(`source-${source}`);
      }
    },
  },
  'settings-agents-rows': {
    async run(d) {
      await ready(d, 'settings');
      d.snap('global-and-session');
      d.status({ ...fullStatus(), settings: { ...SETTINGS, enabled: false }, agents: { claude: 'session', codex: undefined, opencode: 'global' } });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('graph-off');
      d.status({ ...fullStatus(), client: { running: false, error: 'Exited with code 2' }, agents: undefined });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('no-agents-and-client-error');
    },
  },
  'settings-delete-graph': {
    async run(d) {
      await ready(d, 'settings');
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="delete"]`);
      d.snap('confirm');
      await d.dialogCancel();
      d.snap('cancelled');
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="delete"]`);
      d.status(withFolder(fullStatus(), API, f => folderStatus(String(f.path), { mode: 'in-place' })));
      await d.dialogSubmit();
      await flush(d);
      d.snap('deleted');
      d.answer('knowledgeDeleteIndex', { error: 'The graph is in use' });
      await d.click(`.kn-set-folder[data-kn-folder="${WORKTREE}"] [data-kn-act="delete"]`);
      await d.dialogSubmit();
      await flush(d);
      d.snap('delete-error');
    },
  },
  'settings-link-disabled-with-one-folder': {
    variant: 'single',
    async run(d) {
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, 'work-demo', 300, 90, { mode: 'project' }), indexedFolder(APP, 'work-demo-app', 1200, 5, { mode: 'in-place' })] });
      await d.open('settings');
      await flush(d);
      d.snap('settings');
    },
  },
  'settings-busy-folder': {
    async run(d) {
      await ready(d, 'settings', withFolder(fullStatus(), API, f => ({ ...f, job: { state: 'running', kind: 'refresh' } })));
      d.snap('busy-folder');
    },
  },

  // --- Agents ---
  'agents-ask-explore': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-act="ask-agent"]');
      d.snap('dialog');
      await d.dialogSubmit();
      d.snap('empty-question');
      await d.input('[data-kn-field="question"]', 'How does a request reach the database?');
      await d.change('[data-kn-field="cli"]', 'codex');
      await d.dialogSubmit();
      await flush(d);
      d.snap('started');
    },
  },
  'agents-ask-error': {
    async run(d) {
      await ready(d);
      d.answer('knowledgePrompt', { error: 'The prompt is not available' });
      await d.click('[data-kn-act="ask-agent"]');
      await d.input('[data-kn-field="question"]', 'Where is it?');
      await d.dialogSubmit();
      await flush(d);
      d.snap('prompt-error');
      await d.dialogCancel();
      d.snap('cancelled');
    },
  },
  'agents-install': {
    async run(d) {
      await d.knInstallAgents();
      await flush(d);
      d.snap('preview');
      await d.dialogSubmit();
      await flush(d);
      d.snap('installed');
    },
  },
  'agents-install-errors': {
    async run(d) {
      d.answer('knowledgeInstallAgents', (opts: Json) => (opts.dryRun ? { error: 'The installer is missing' } : { ok: true }));
      await d.knInstallAgents();
      await flush(d);
      d.snap('preview-error-alert');
      d.answer('knowledgeInstallAgents', (opts: Json) => (opts.dryRun ? { output: '' } : { error: 'The agent config is read-only', output: `${'x'.repeat(700)}tail of the output` }));
      await d.knInstallAgents();
      await flush(d);
      await d.dialogSubmit();
      await flush(d);
      d.snap('install-error');
    },
  },

  // --- The tab reached from the rest of the page ---
  'links-side-card': {
    async run(d) {
      d.status(fullStatus());
      await d.sideCard();
      await flush(d);
      d.snap('card');
      await d.sideCard();
      await flush(d);
      d.snap('cached-card');
      await d.tick(31_000);
      d.status({ ...fullStatus(), folders: [folderStatus(ROOT, { mode: 'project', job: { state: 'running' } }), folderStatus(APP, { mode: 'in-place' })] });
      await d.sideCard();
      await flush(d);
      d.snap('card-after-ttl');
      d.status(fullStatus());
      await d.input('.kn-side-search input', 'parse config');
      await d.submit('.kn-side-search');
      await flush(d);
      await flush(d);
      d.snap('searched');
    },
  },
  'links-side-card-open-and-search-empty': {
    async run(d) {
      await d.sideCard();
      await flush(d);
      await d.click('#ws-kn-card [data-kn-act="open"]');
      await flush(d);
      d.snap('opened');
      await d.showTab('overview');
      await d.submit('.kn-side-search');
      d.snap('other-tab');
    },
  },
  'links-side-card-off-and-unavailable': {
    async run(d) {
      d.answer('getKnowledgeSettings', { settings: { enabled: false } });
      await d.sideCard();
      await flush(d);
      d.snap('off');
      d.answer('getKnowledgeSettings', { settings: { enabled: true } });
      d.answer('getKnowledgeStatus', { error: 'The program could not start' });
      await d.sideCard();
      await flush(d);
      d.snap('unavailable');
    },
  },
  'links-side-card-no-folders': {
    async run(d) {
      d.status({ binary: { ...BINARY }, folders: [] });
      await d.sideCard();
      await flush(d);
      d.snap('no-folders');
    },
  },
  'links-open-impact-from-outside': {
    async run(d) {
      d.status(fullStatus());
      await d.knIsAttached(APP);
      await d.knIsAttached('/work/not-attached');
      await d.knImpactButtonHtml();
      await d.knOpenImpact('/work/not-attached', 'branch', '');
      d.snap('refused-not-attached');
      await d.showTab('git');
      await d.knOpenImpact(APP, 'since', 'abc1234');
      await flush(d);
      d.snap('impact-since');
      await d.knOpenImpact(API, 'uncommitted');
      await flush(d);
      d.snap('impact-uncommitted-in-tab');
      await d.knOpenImpact(APP, 'branch');
      await flush(d);
      d.snap('impact-branch-default-ref');
    },
  },
  'links-open-file-symbols': {
    async run(d) {
      d.status(fullStatus());
      await d.knOpenFileSymbols(APP, '');
      await d.knOpenFileSymbols('/work/not-attached', 'src/a.ts');
      d.snap('refused');
      await d.showTab('files');
      await d.knOpenFileSymbols(APP, 'src/config.ts');
      await flush(d);
      d.snap('symbols-of-file');
      await d.knOpenFileSymbols(API, 'lib/index.ts');
      await flush(d);
      d.snap('symbols-in-tab');
    },
  },
  'links-open-search': {
    async run(d) {
      d.status(fullStatus());
      await d.showTab('overview');
      await d.knOpenSearch(APP, 'parse');
      await flush(d);
      d.snap('search-with-query');
      await d.knOpenSearch(API, '  ');
      await flush(d);
      d.snap('search-blank-query');
    },
  },
  'links-git-menu': {
    async run(d) {
      d.status(fullStatus());
      await d.knGitMenuItems('uncommitted');
      await d.knGitMenuItems('commit', 'abc1234');
      await d.knGitMenuItems('commit');
      await d.knGitMenuItems('other');
      await d.knGitMenuItems('uncommitted', undefined, '/work/not-attached');
      await d.knGitMenuItems('commit', 'abc1234', API);
      await d.showTab('git');
      await d.menuClick('Impact of the changes since this Commit');
      await flush(d);
      d.snap('menu-opened-impact');
      await d.menuClick('Impact of the uncommitted changes');
      await flush(d);
      d.snap('menu-item-uncommitted');
    },
  },

  // --- Live updates ---
  'changed-status-redraws-views': {
    async run(d) {
      await ready(d);
      d.status(withFolder(fullStatus(), APP, f => ({ ...f, index: { ...(f.index as Json), nodes: 1300, indexed_at: ago(0) } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      d.snap('before-debounce');
      await d.tick(250);
      await flush(d);
      d.snap('overview-redrawn');
    },
  },
  'changed-bar-only-keeps-typing-and-focus': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'half typed');
      d.snap('typed');
      d.status(withFolder(fullStatus(), APP, f => ({ ...f, job: { state: 'running', kind: 'refresh' } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('bar-only-refreshing');
      d.status(withFolder(fullStatus(), APP, f => ({ ...f, index: { ...(f.index as Json), nodes: 1500, indexed_at: ago(0) } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('bar-only-refreshed');
    },
  },
  'changed-gate-changes-redraw-view': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'half typed');
      d.status({ ...fullStatus(), client: { running: false, halted: true, error: 'It keeps stopping' } });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('halted');
      d.status(fullStatus());
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('recovered');
    },
  },
  'changed-nothing-new': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'kept');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('same-status');
    },
  },
  'changed-debounce-other-project-and-hidden-tab': {
    async run(d) {
      await ready(d);
      await d.emit('onKnowledgeChanged', { projectId: 'other' });
      await d.tick(250);
      await flush(d);
      d.snap('other-project-ignored');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(100);
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.emit('onKnowledgeChanged', undefined);
      await d.tick(250);
      await flush(d);
      d.snap('debounced-one-status-call');
      await d.showTab('settings');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('tab-not-showing-no-call');
    },
  },
  'changed-traces-and-deleted-reasons': {
    async run(d) {
      await ready(d, 'adr');
      await d.emit('onKnowledgeChanged', { projectId: 'p1', folderPath: APP, reason: 'traces' });
      await d.tick(250);
      await flush(d);
      d.snap('traces');
      await d.emit('onKnowledgeChanged', { projectId: 'p1', folderPath: APP, reason: 'deleted' });
      await d.tick(250);
      await flush(d);
      d.snap('deleted');
      await d.emit('onKnowledgeChanged', { folderPath: API, reason: 'adr' });
      await d.tick(250);
      await flush(d);
      d.snap('no-project-id');
    },
  },
  'status-request-superseded': {
    async run(d) {
      d.status(fullStatus());
      d.hold('getKnowledgeStatus');
      await d.open();
      d.snap('first-pending');
      await d.redraw();
      d.snap('second-pending');
      d.release('getKnowledgeStatus', fullStatus());
      await flush(d);
      d.snap('settled');
    },
  },

  // --- IPC errors ---
  'ipc-errors-index-and-settings': {
    async run(d) {
      await ready(d, 'settings');
      d.answer('knowledgeIndex', { error: 'Indexing is already running' });
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="index-folder"]`);
      d.answer('knowledgeIndexAll', { error: 'Another indexing is running' });
      await d.click('.kn-settings [data-kn-act="index-all"]');
      d.answer('knowledgePickBinary', { error: 'Not an executable file' });
      await d.click('.kn-settings [data-kn-act="pick-binary"]');
      await flush(d);
      d.snap('alerts');
    },
  },
};

export const SCENARIO_NAMES = Object.keys(SCENARIOS);
