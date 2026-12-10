// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// views/knowledge (legacy project-knowledge-explore.js): the trace's arguments, the graph and the
// source as markup, with hostile names kept as text.
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The TypeScript and React modules of views/knowledge (tsx loads them). The markup builders of the
// legacy file are components now: they are drawn as static markup, with the same inputs.
const { JSDOM } = require('jsdom');
globalThis.document = new JSDOM('<!doctype html><html><body></body></html>').window.document;
globalThis.window = { api: { platform: 'darwin' } };
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { knTraceArgs } = require('../src/renderer/views/knowledge/explore-state.ts');
const { KnSymbolRow } = require('../src/renderer/views/knowledge/explore-common.tsx');
const { TraceGraph } = require('../src/renderer/views/knowledge/trace.tsx');
const { KnSource, KnNames } = require('../src/renderer/views/knowledge/symbol.tsx');
const { clearKnowledgeViews, knowledgeViewComponent } = require('../src/renderer/views/knowledge/registry.ts');
const { installKnowledgeIsland } = require('../src/renderer/views/knowledge/island.ts');
const { installKnowledgeIsland: publishKnowledgeNames } = require('../testing/page-names/views/knowledge/island.ts');

const markup = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const project = { id: 'p1', root: '/work/proj', folders: [] };

function load() {
  clearKnowledgeViews();
  installKnowledgeIsland();
  publishKnowledgeNames();
  return {
    knTraceArgs,
    knTraceGraphHtml: (d) => markup(TraceGraph, { project, folder: '/f', d: { init: true, ...d }, hostRef: { current: null }, full: () => {} }),
    knSourceHtml: (source, start, mark) => markup(KnSource, { source, start, mark }),
    knSymbolRowHtml: (item, id) => markup(KnSymbolRow, { item: { end: null, ...item }, id }),
    knNamesHtml: (names, kind) => markup(KnNames, { names, kind, onName: () => {} }),
    knViewRenderers: { search: knowledgeViewComponent('search'), trace: knowledgeViewComponent('trace') },
  };
}

test('the explore views register with the tab', () => {
  const api = load();
  assert.equal(typeof api.knViewRenderers.search, 'function');
  assert.equal(typeof api.knViewRenderers.trace, 'function');
});

test('trace arguments: risk labels always, the mode only when not calls, tests when asked', () => {
  const api = load();
  assert.deepEqual(JSON.parse(JSON.stringify(api.knTraceArgs({ mode: 'calls', tests: false }, 'shop.api.charge', 1, 'both'))),
    { function_name: 'shop.api.charge', direction: 'both', depth: 1, limit: 200, risk_labels: true });
  const args = api.knTraceArgs({ mode: 'data_flow', tests: true }, 'charge', 3, 'outbound');
  assert.equal(args.mode, 'data_flow');
  assert.equal(args.include_tests, true);
});

test('the graph keeps hostile names as text and marks the risk on each node', () => {
  const api = load();
  const html = api.knTraceGraphHtml({
    tree: { qn: 'r', name: '<img src=x onerror=1>', callees: [{ qn: 'shop."><svg onload=1>', name: '"><svg onload=1>', risk: 'CRITICAL' }] },
    selected: null,
  });
  assert.doesNotMatch(html, /<img|<svg onload/);
  assert.match(html, /--kn-risk:#e05070/);
  assert.match(html, /class="kn-node kn-node--root"/);
  assert.match(html, /kn-node-more/, 'an unopened node offers its next step');
  assert.match(html, /<path d="M/, 'one edge from the root to its callee');
});

test('source lines are numbered from the symbol\'s first line, and escaped', () => {
  const api = load();
  const html = api.knSourceHtml('function a() {\n  return "<b>";\n}\n', 10, 10);
  assert.match(html, /kn-src-no">10</);
  assert.match(html, /kn-src-no">12</);
  assert.match(html, /kn-src-line--mark/);
  assert.match(html, /&lt;b&gt;/);
  assert.doesNotMatch(html, /<b>/);
});

test('result rows and neighbour names escape what CBM returns', () => {
  const api = load();
  const row = api.knSymbolRowHtml({ qn: 'x."><b>', name: '<b>bold</b>', label: 'Function', file: 'a"b.js', start: 3 }, 0);
  assert.doesNotMatch(row, /<b>/);
  assert.match(row, /a("|&quot;)b\.js:3/, 'quotes in text content are harmless');
  assert.doesNotMatch(row, /title="x\."><b>/);
  const names = api.knNamesHtml(['cbm-locator.test.js', '"><i>'], 'in');
  assert.match(names, />cbm-locator\.test\.js</, 'module names keep their dots');
  assert.doesNotMatch(names, /<i>/);
});
