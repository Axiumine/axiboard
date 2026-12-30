// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search, Trace, Impact, Query, ADR, Coverage and Compare views of the Node Knowledge tab:
// the arguments they send, the markup of their pieces with hostile names kept as text, and their
// registration. The views as a whole are checked against the legacy tab by knowledge.golden.test.tsx.
import { afterEach, describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { knMarkdownHtml, KN_ADR_TEMPLATE } from './adr';
import { KnCompareList } from './compare';
import { knCountText } from './coverage';
import { KnSymbolRow } from './explore-common';
import { knTraceArgs } from './explore-state';
import { ImpactResultView, knImpactArgs } from './impact';
import { clearKnowledgeViews, registeredKnowledgeViews } from './registry';
import { TraceGraph } from './trace';
import { KnSource } from './symbol';
import { installKnowledgeIsland } from './island';
import type { KnProject } from './state';
import type { Impact } from '../../../../shared/src/knowledge-model';
import type { TraceView } from './explore-state';
import type { ImpactView } from './impact';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const project: KnProject = { id: 'p1', root: '/work/proj', folders: [] };

afterEach(() => {
  Reflect.deleteProperty(window, 'marked');
  Reflect.deleteProperty(window, 'DOMPurify');
  clearKnowledgeViews();
});

describe('arguments', () => {
  test('trace: risk labels always, the mode only when not calls, tests when asked', () => {
    expect(knTraceArgs({ mode: 'calls', tests: false }, 'shop.api.charge', 1, 'both')).toEqual({ function_name: 'shop.api.charge', direction: 'both', depth: 1, limit: 200, risk_labels: true });
    const args = knTraceArgs({ mode: 'data_flow', tests: true }, 'charge', 3, 'outbound');
    expect(args.mode).toBe('data_flow');
    expect(args.include_tests).toBe(true);
  });

  test('impact: HEAD for uncommitted work, the reference as typed, the depth capped', () => {
    const base = { scope: 'impact', depth: 2, fixpoint: false, against: 'uncommitted', ref: '' };
    expect(knImpactArgs(base).since).toBe('HEAD');
    expect(knImpactArgs({ ...base, against: 'branch', ref: ' dev ' }).base_branch).toBe('dev');
    expect(knImpactArgs({ ...base, against: 'branch', ref: '' }).base_branch).toBeUndefined();
    expect(knImpactArgs({ ...base, against: 'since', ref: 'v1.2.0' }).since).toBe('v1.2.0');
    const deep = knImpactArgs({ ...base, depth: 99, fixpoint: true }, 'cur1');
    expect(deep).toMatchObject({ depth: 8, fixpoint: true, impact_cursor: 'cur1', via: true });
  });

  test('coverage counts: the whole count, or how many of them are listed', () => {
    expect(knCountText(410, 410)).toBe('410');
    expect(knCountText(1345, 500)).toBe('500 of 1,345 listed');
  });
});

describe('markup keeps what CBM returns as text', () => {
  test('the graph marks the risk of each node and opens the unopened', () => {
    const tree = { qn: 'r', name: '<img src=x onerror=1>', callees: [{ qn: 'shop."><svg onload=1>', name: '"><svg onload=1>', risk: 'CRITICAL' }] };
    const d = partly<TraceView>({ init: true, tree, selected: null });
    const html = renderToStaticMarkup(<TraceGraph project={project} folder="/f" d={d} hostRef={{ current: null }} full={() => undefined} />);
    expect(html).not.toMatch(/<img|<svg onload/);
    expect(html).toMatch(/--kn-risk:#e05070/);
    expect(html).toMatch(/class="kn-node kn-node--root"/);
    expect(html).toMatch(/kn-node-more/);
    expect(html).toMatch(/<path d="M/);
  });

  test("source lines are numbered from the symbol's first line, and escaped", () => {
    const html = renderToStaticMarkup(<KnSource source={'function a() {\n  return "<b>";\n}\n'} start={10} mark={10} />);
    expect(html).toMatch(/kn-src-no">10</);
    expect(html).toMatch(/kn-src-no">12</);
    expect(html).toMatch(/kn-src-line--mark/);
    expect(html).toMatch(/&lt;b&gt;/);
    expect(html).not.toMatch(/<b>/);
  });

  test('result rows escape what CBM returns', () => {
    const row = renderToStaticMarkup(<KnSymbolRow item={{ qn: 'x."><b>', name: '<b>bold</b>', label: 'Function', file: 'a"b.js', start: 3, end: null }} id={0} />);
    expect(row).not.toMatch(/<b>/);
    expect(row).not.toMatch(/title="x\."><b>/);
    expect(row).toMatch(/a(&quot;|")b\.js:3/);
  });

  test('impact and compare results escape names and titles', () => {
    const d = partly<ImpactView>({
      error: null,
      loading: false,
      result: partly<Impact>({
        changedFiles: ['"><img src=x>'],
        changedTotal: 1,
        seeds: 1,
        impactedTotal: 1,
        base: 'main',
        modules: [{ module: '<b>m</b>', count: 1 }],
        impacted: [partly<Impact['impacted'][number]>({ qn: 'x."><svg>', name: '<svg onload=1>', label: 'Function', file: 'a.js', hop: 1, viaName: '<i>v</i>', viaEdge: 'CALLS' })],
      }),
    });
    const impact = renderToStaticMarkup(<ImpactResultView project={project} folder="/f" d={d} run={() => Promise.resolve()} />);
    expect(impact).not.toMatch(/<img|<svg|<b>m|<i>v/);
    const compare = renderToStaticMarkup(<KnCompareList title="Only in <x>" items={[{ qn: 'q', name: '<b>', label: 'Function', file: '"><i>', start: null, end: null }]} kind="nodes" />);
    expect(compare).not.toMatch(/<b>|<i>|Only in <x>/);
  });

  test('ADR Markdown goes through DOMPurify, and is plain text without it', () => {
    expect(knMarkdownHtml('<img src=x onerror=1>')).toBe('<pre>&lt;img src=x onerror=1&gt;</pre>');
    Reflect.set(window, 'marked', { parse: (t: string) => `<p>${t}</p>` });
    Reflect.set(window, 'DOMPurify', { sanitize: (h: string) => h.replace(/ onerror=[^ >]+/g, '') });
    expect(knMarkdownHtml('<img src=x onerror=1>')).toBe('<p><img src=x></p>');
  });

  test('the ADR template is a record with its four sections', () => {
    expect(KN_ADR_TEMPLATE).toMatch(/^# Architecture decisions\n/);
    expect(KN_ADR_TEMPLATE.match(/^## /gm)).toHaveLength(4);
  });
});

test('the island registers the views in the order the legacy files loaded', () => {
  clearKnowledgeViews();
  installKnowledgeIsland();
  expect(registeredKnowledgeViews()).toEqual(['search', 'trace', 'impact', 'query', 'adr', 'coverage', 'compare', 'lens']);
});
