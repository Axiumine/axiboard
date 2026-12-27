// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// views/knowledge (legacy project-knowledge-analysis.js): the arguments Impact sends, and results as
// markup with hostile names kept as text.
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The TypeScript and React modules of views/knowledge (tsx loads them). The markup builders of the
// legacy file are components now: they are drawn as static markup, with the same inputs; the Coverage
// view is mounted in a jsdom page, as the tab does.
const { JSDOM } = require('jsdom');
// R23g: the editor, marked and DOMPurify are the names on the test's window: the registry the modules ask reads them there.
require('../testing/page-names/app/page-vendors-window.ts');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const React = require('react');
const { flushSync } = require('react-dom');
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const state = require('../src/renderer/views/knowledge/state.ts');
const { knImpactArgs, ImpactResultView } = require('../src/renderer/views/knowledge/impact.tsx');
const { QueryResults } = require('../src/renderer/views/knowledge/query.tsx');
const { knMarkdownHtml } = require('../src/renderer/views/knowledge/adr.tsx');
const { KnCompareList } = require('../src/renderer/views/knowledge/compare.tsx');
require('../src/renderer/views/knowledge/coverage.tsx'); // registers the Coverage view
const { clearKnowledgeViews, knowledgeViewComponent } = require('../src/renderer/views/knowledge/registry.ts');
const { installKnowledgeIsland } = require('../src/renderer/views/knowledge/island.ts');
const { installKnowledgeIsland: publishKnowledgeNames } = require('../testing/page-names/views/knowledge/island.ts');

const markup = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const project = { id: 'p1', root: '/work/proj', folders: [] };

/** The page's window: what the views read of it (window.api, marked and DOMPurify), as the test gives it. */
function load(windowStub = {}) {
  for (const name of ['api', 'marked', 'DOMPurify']) delete globalThis.window[name];
  Object.assign(globalThis.window, windowStub);
  state.knowledgeTabs.clear();
  clearKnowledgeViews();
  installKnowledgeIsland();
  publishKnowledgeNames();
  return {
    knImpactArgs,
    knImpactResultHtml: (d) => markup(ImpactResultView, { project, folder: '/f', d: { error: null, loading: false, ...d }, run: () => Promise.resolve() }),
    knQueryResultHtml: (d) => markup(QueryResults, { d: { error: null, loading: false, ...d }, api: { paint: null }, run: () => Promise.resolve() }),
    knMarkdownHtml,
    knCompareListHtml: (title, items, kind) => markup(KnCompareList, { title, items: items.map((item) => ({ qn: 'q', start: null, end: null, ...item })), kind }),
    knViewRenderers: Object.fromEntries(['impact', 'query', 'adr', 'coverage', 'compare'].map((id) => [id, knowledgeViewComponent(id)])),
    knState: state.knState,
  };
}

test('the analysis views register with the tab', () => {
  const api = load();
  for (const view of ['impact', 'query', 'adr', 'coverage', 'compare']) assert.equal(typeof api.knViewRenderers[view], 'function', view);
});

test('Impact compares uncommitted work with HEAD, a branch with its base, or since a ref', () => {
  const api = load();
  const base = { scope: 'impact', depth: 2, fixpoint: false, ref: '' };
  assert.equal(api.knImpactArgs({ ...base, against: 'uncommitted' }).since, 'HEAD');
  const branch = api.knImpactArgs({ ...base, against: 'branch', ref: ' main ' });
  assert.equal(branch.base_branch, 'main');
  assert.equal(branch.since, undefined);
  assert.equal(api.knImpactArgs({ ...base, against: 'branch', ref: '' }).base_branch, undefined, 'empty: CBM picks the base');
  assert.equal(api.knImpactArgs({ ...base, against: 'since', ref: 'v1.2.0' }).since, 'v1.2.0');
  const deep = api.knImpactArgs({ ...base, against: 'uncommitted', depth: 99, fixpoint: true }, 'cur1');
  assert.equal(deep.depth, 8);
  assert.equal(deep.fixpoint, true);
  assert.equal(deep.impact_cursor, 'cur1');
  assert.equal(deep.via, true);
});

test('results keep hostile names as text', () => {
  const api = load();
  const impact = api.knImpactResultHtml({
    result: {
      changedFiles: ['"><img src=x>'],
      changedTotal: 1,
      seeds: 1,
      impactedTotal: 1,
      base: 'main',
      modules: [{ module: '<b>m</b>', count: 1 }],
      impacted: [{ qn: 'x."><svg>', name: '<svg onload=1>', label: 'Function', file: 'a.js', hop: 1, viaName: '<i>v</i>', viaEdge: 'CALLS' }],
    },
  });
  assert.doesNotMatch(impact, /<img|<svg|<b>m|<i>v/);
  const query = api.knQueryResultHtml({ result: { columns: ['<th>'], rows: [['"><script>']], total: 1, hasMore: false, truncated: false } });
  assert.doesNotMatch(query, /<script>|<th><th>/);
  assert.match(query, /<th>&lt;th&gt;<\/th>/);
  const compare = api.knCompareListHtml('Only in <x>', [{ name: '<b>', label: 'Function', file: '"><i>' }], 'nodes');
  assert.doesNotMatch(compare, /<b>|<i>|Only in <x>/);
});

test('ADR Markdown goes through DOMPurify, and is plain text without it', () => {
  const plain = load({});
  assert.equal(plain.knMarkdownHtml('<img src=x onerror=1>'), '<pre>&lt;img src=x onerror=1&gt;</pre>');
  const sanitized = load({ marked: { parse: (t) => `<p>${t}</p>` }, DOMPurify: { sanitize: (h) => h.replace(/ onerror=[^ >]+/g, '') } });
  assert.equal(sanitized.knMarkdownHtml('<img src=x onerror=1>'), '<p><img src=x></p>');
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

test('Coverage asks for every row, gives whole counts, counts a left-out folder by name, and lists the repositories inside', async () => {
  const asked = [];
  const dirs = ['.claude', 'backend/.claude', 'frontend/.claude', 'frontend/src/.claude', '.git'];
  const windowStub = {
    api: {
      knowledgeQuery: async (id, folder, tool, args) => {
        asked.push({ tool, args });
        return {
          parse_partial: { files: [{ path: 'db/1.sql', error_ranges: '3-9' }], count: 410 },
          not_indexed: { dirs, dirs_count: dirs.length, files: [{ path: 'a.png', reason: 'binary' }], files_count: 1345, truncated: true },
        };
      },
      knowledgeModules: async () => ({
        modules: [
          { path: '/work/api/libs/auth', rel: 'libs/auth', kind: 'submodule', state: 'in', gaps: 3, graph: 'api' },
          { path: '/work/api/tools/<x>', rel: 'tools/<x>', kind: 'clone', state: 'out', gaps: 0, graph: null },
        ],
        limited: false,
      }),
    },
  };
  const api = load(windowStub);
  const project = { id: 'cov', root: '/work/proj', folders: [{ path: '/work/api', mode: 'in-place' }] };
  const view = document.createElement('div');
  document.body.appendChild(view);
  // The tab's state: the folder's status with a graph CBM made of a subfolder.
  api.knState(project).status = { folders: [{ path: '/work/api', indexed: true, index: { indexed_at: 't1' }, inner: [{ name: 'work-api-backend', path: '/work/api/backend', rel: 'backend' }] }] };
  const root = createRoot(view);
  flushSync(() =>
    root.render(
      React.createElement(api.knViewRenderers.coverage, {
        project,
        folder: '/work/api',
        body: document.createElement('div'),
        state: api.knState(project),
        hostRef: { current: view },
        redraw: () => {},
        redrawTab: () => {},
      }),
    ),
  );
  await settle();
  const status = asked.find((a) => a.tool === 'index_status');
  assert.equal(status.args.diagnostics, 'full', 'every row, not five samples');
  const html = view.innerHTML;
  assert.match(html, /1 of 410 listed files/, 'the whole count beside the rows listed');
  assert.match(html, /1 of 1,345 listed files · 5 folders/);
  assert.match(html, /<span class="mono">\.claude<\/span><b>4<\/b>/, '.claude counted once by name, in each place');
  assert.match(html, /title="\.claude is left out in 4 places: \(top\), backend, frontend, frontend\/src"/);
  assert.match(html, /not a cut made by Axiboard/);
  assert.match(html, /lists at most 500 rows of each list/);
  assert.match(html, /Repositories inside/);
  assert.match(html, /libs\/auth[\s\S]*in this graph · 3 gaps flagged/);
  assert.match(html, /tools\/&lt;x&gt;[\s\S]*in no graph[\s\S]*data-kn-module-attach="1"/, 'a repository the rules leave out can be attached; its name stays text');
  assert.match(html, /Other graphs inside this folder[\s\S]*backend[\s\S]*data-kn-inner-delete="0"/);
});
