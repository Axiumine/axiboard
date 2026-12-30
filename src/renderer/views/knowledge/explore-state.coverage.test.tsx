// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the explore views of the Node Knowledge tab keep and ask (explore-state.ts): the searches by symbol and by code,
// the symbol panel, the trace of a symbol and the opening of one of its nodes.
import { describe, expect, test, vi } from 'vitest';
import { knExpandNode, knLoadSymbol, knOpenSymbolPanel, knOpenTrace, knRunSearch, knRunTrace, knSearch, knTraceState } from './explore-state';
import type { SearchPage, SearchView, SymbolState, TraceNode } from './explore-state';
import { knState, knTabHooks } from './state';
import { at, knowledgeHarness, project } from './knowledge.scenarios';
import { fieldsOf } from '../../../common/unknown-values';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const P = project();

const table = (rows: unknown[][], extra: Record<string, unknown> = {}) => ({ cols: ['qn', 'name', 'label', 'file', 'hop'], rows, ...extra });
/** What knowledgeQuery answers for each tool, by name. */
const tools = (byTool: Record<string, unknown>) => {
  h.answers.knowledgeQuery = (_p, _f, tool) => {
    return byTool[String(tool)];
  };
};
const queryArgs = (tool: string) => h.calls.filter((c) => c[0] === 'knowledgeQuery' && c[1][2] === tool).map((c) => c[1][3]);

describe('the search', () => {
  const search = (init: Partial<SearchView> = {}): SearchView => Object.assign(knSearch(knState(P), '/work/api'), init);

  test('nothing to look for empties the results', async () => {
    const d = search({ results: partly<SearchPage>({ kind: 'symbols' }), query: '  ', namePattern: ' ', filePattern: '' });
    await knRunSearch(P, '/work/api', d);
    expect(d.results).toBeNull();
    expect(h.calls).toEqual([]);
  });

  test('by symbol: the filters it was given, the meaning of the query, and the next page added to the first', async () => {
    tools({ search_graph: table([['x.a', 'a', 'Function', 'x.ts', 1]], { total: 60, has_more: true, next_offset: 30 }) });
    const d = search({ query: ' charge ', label: 'Function', namePattern: ' ch* ', filePattern: ' src/** ', meaning: true });
    await knRunSearch(P, '/work/api', d);
    expect(queryArgs('search_graph')[0]).toEqual({ limit: 30, offset: 0, query: 'charge', label: 'Function', name_pattern: 'ch*', file_pattern: 'src/**', semantic_query: ['charge'] });
    expect(d.results).toMatchObject({ kind: 'symbols', total: 60, nextOffset: 30 });
    tools({ search_graph: table([['x.b', 'b', 'Function', 'x.ts', 1]], { total: 60, has_more: false, next_offset: null }) });
    await knRunSearch(P, '/work/api', d, { more: true });
    expect(queryArgs('search_graph')[1]).toEqual({ limit: 30, offset: 30, query: 'charge', label: 'Function', name_pattern: 'ch*', file_pattern: 'src/**' });
    expect(d.results?.items).toHaveLength(2);
    expect(d.loading).toBe(false);
    await knRunSearch(P, '/work/api', d, { more: true });
    expect(queryArgs('search_graph')[2]).toMatchObject({ offset: 0 });
  });

  test("by symbol: a name pattern alone, and a failed answer is the view's error and keeps the results", async () => {
    tools({ search_graph: { error: 'index busy' } });
    const d = search({ namePattern: 'ch*' });
    d.results = partly<SearchPage>({ kind: 'symbols', items: [] });
    await knRunSearch(P, '/work/api', d);
    expect(queryArgs('search_graph')[0]).toEqual({ limit: 30, offset: 0, name_pattern: 'ch*' });
    expect(d.error).toBe('index busy');
    expect(d.results).toMatchObject({ kind: 'symbols' });
    d.results = partly<SearchPage>({ kind: 'code' });
    d.query = 'q';
    await knRunSearch(P, '/work/api', d, { more: true });
    expect(queryArgs('search_graph')[1]).toMatchObject({ offset: 0 });
  });

  test('by code: the pattern, as a regular expression or not, the next page after the first, and an error', async () => {
    tools({ search_code: { ...table([['x.a', 'a', 'Function', 'x.ts', 1]]), total_results: 1, has_more: true } });
    const d = search({ kind: 'code', query: 'foo(', regex: true, filePattern: ' *.ts ' });
    await knRunSearch(P, '/work/api', d);
    expect(queryArgs('search_code')[0]).toEqual({ pattern: 'foo(', limit: 20, result_offset: 0, context: 0, regex: true, file_pattern: '*.ts' });
    expect(d.results).toMatchObject({ kind: 'code', nextOffset: null });
    await knRunSearch(P, '/work/api', d, { more: true });
    expect(queryArgs('search_code')[1]).toMatchObject({ result_offset: 0 });
    expect(d.results?.items).toHaveLength(2);
    d.regex = false;
    d.filePattern = '';
    d.results = partly<SearchPage>({ kind: 'code', nextOffset: 20, items: [], raw: [] });
    await knRunSearch(P, '/work/api', d, { more: true });
    expect(queryArgs('search_code')[2]).toEqual({ pattern: 'foo(', limit: 20, result_offset: 20, context: 0 });
    tools({ search_code: { error: 'bad regex' } });
    await knRunSearch(P, '/work/api', d);
    expect(d.error).toBe('bad regex');
    expect(d.results).toMatchObject({ kind: 'code' });
  });
});

describe('the symbol panel', () => {
  const sym = (): SymbolState => ({ qn: 'x.a', data: null, loading: false, error: null, outline: null });

  test('a symbol with its file also gets the outline of the file; one outside the folder does not', async () => {
    tools({ get_code_snippet: { qualified_name: 'x.a', file_path: '/work/api/src/a.ts', source: 'code' }, get_file_outline: table([['x.a', 'a', 'Function', 'src/a.ts', 1]], { file_path: 'src/a.ts', total: 1 }) });
    const s = sym();
    await knLoadSymbol(P, '/work/api', s);
    expect(s.data?.file).toBe('/work/api/src/a.ts');
    expect(s.outline?.items).toHaveLength(1);
    expect(queryArgs('get_file_outline')[0]).toEqual({ file_path: 'src/a.ts', limit: 200 });
    tools({ get_code_snippet: { qualified_name: 'x.a', file_path: '/elsewhere/a.ts' }, get_file_outline: table([]) });
    const outside = sym();
    await knLoadSymbol(P, '/work/api', outside);
    expect(outside.outline).toBeNull();
    expect(queryArgs('get_file_outline')).toHaveLength(1);
  });

  test('an outline that failed is none; an error and an ambiguous name stop there', async () => {
    tools({ get_code_snippet: { qualified_name: 'x.a', file_path: 'src/a.ts' }, get_file_outline: { error: 'no outline' } });
    const s = sym();
    await knLoadSymbol(P, '/work/api', s);
    expect(s.outline).toBeNull();
    tools({ get_code_snippet: { error: 'unknown symbol' } });
    const failed = sym();
    await knLoadSymbol(P, '/work/api', failed);
    expect(failed.error).toBe('unknown symbol');
    expect(failed.loading).toBe(false);
    tools({ get_code_snippet: { status: 'ambiguous', suggestions: [{ qualified_name: 'x.a' }, { qualified_name: 'y.a' }] } });
    const ambiguous = sym();
    await knLoadSymbol(P, '/work/api', ambiguous);
    expect(ambiguous.ambiguity?.suggestions).toHaveLength(2);
    expect(ambiguous.data).toBeNull();
  });

  test('opening a symbol selects the Search view of its folder, on the tab or after showing the tab', () => {
    const render = vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
    h.page.tab = 'files';
    knOpenSymbolPanel(P, '/work/web', 'x.a');
    expect(h.page.tab).toBe('knowledge');
    expect(render).not.toHaveBeenCalled();
    expect(knState(P)).toMatchObject({ folder: '/work/web', view: 'search' });
    expect(knSearch(knState(P), '/work/web').symbol).toMatchObject({ qn: 'x.a', data: null });
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    knOpenSymbolPanel(P, '/work/api', 'x.b');
    expect(render).toHaveBeenCalledTimes(1);
  });
});

describe('the trace', () => {
  const trace = () => knTraceState(knState(P), '/work/api');

  test('opening one names the symbol (by its own name, else by the end of its qualified name) and runs on its own', () => {
    vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
    h.viewer.id = 'project-viewer';
    knOpenTrace(P, '/work/api', 'shop.api.charge', 'Charge');
    expect(trace()).toMatchObject({ name: 'shop.api.charge', label: 'Charge', autorun: true, tree: null, list: null });
    knOpenTrace(P, '/work/api', 'shop.api.refund');
    expect(trace().label).toBe('refund');
    expect(knState(P).view).toBe('trace');
  });

  test('without a name nothing is asked; the graph asks one step, the list asks the depth, kept between 1 and 10 (3 when it is not a number)', async () => {
    const d = trace();
    await knRunTrace(P, '/work/api', d);
    expect(h.calls).toEqual([]);
    tools({ trace_path: { function: 'shop.api.charge', callers: table([['a.b', 'b', 'Function', 'a.ts', 1]]), callees: table([]) } });
    d.name = ' shop.api.charge ';
    await knRunTrace(P, '/work/api', d);
    expect(queryArgs('trace_path')[0]).toMatchObject({ function_name: 'shop.api.charge', depth: 1, direction: 'both' });
    d.show = 'list';
    for (const depth of [4, 99, 0, Number.NaN]) {
      d.depth = depth;
      await knRunTrace(P, '/work/api', d);
    }
    expect(
      queryArgs('trace_path')
        .slice(1)
        .map((a) => fieldsOf(a).depth),
    ).toEqual([4, 10, 3, 3]);
  });

  test('the graph keeps the first step of each side; a trace without callers or callees keeps the raw answer; an error or an ambiguity stops there', async () => {
    const d = trace();
    d.name = 'charge';
    d.label = null;
    tools({
      trace_path: {
        callers: table([
          ['a.up1', 'up1', 'Function', 'a.ts', undefined],
          ['a.up2', 'up2', 'Function', 'a.ts', 2],
        ]),
        callees: table([['a.down', 'down', 'Function', 'a.ts', undefined]]),
      },
    });
    await knRunTrace(P, '/work/api', d);
    expect(d.tree).toMatchObject({ qn: 'charge', name: 'charge', callers: [{ qn: 'a.up1' }], callees: [{ qn: 'a.down' }] });
    expect(d.raw).toBeNull();
    d.label = 'Charge';
    tools({ trace_path: { function: 'shop.charge' } });
    await knRunTrace(P, '/work/api', d);
    expect(d.tree).toMatchObject({ qn: 'shop.charge', name: 'Charge' });
    expect(d.raw).toEqual({ function: 'shop.charge' });
    tools({ trace_path: { error: 'no such function' } });
    await knRunTrace(P, '/work/api', d);
    expect(d.error).toBe('no such function');
    tools({ trace_path: { status: 'ambiguous', suggestions: [{ qualified_name: 'a.charge' }] } });
    await knRunTrace(P, '/work/api', d);
    expect(d.ambiguity?.suggestions).toHaveLength(1);
  });

  test('opening a node of the graph adds the next step on its side', async () => {
    const d = trace();
    d.tree = { qn: 'root', name: 'root', callers: [{ qn: 'a.up', name: 'up', label: null, risk: null }], callees: [{ qn: 'a.down', name: 'down', label: null, risk: null }] };
    const node = (side: 'callers' | 'callees', qn: string, id: string) => partly<TraceNode>({ side, qn, id });
    tools({
      trace_path: {
        callers: table([
          ['b.up2', 'up2', 'Function', 'b.ts', 1],
          ['b.far', 'far', 'Function', 'b.ts', 3],
        ]),
        callees: table([['b.down2', 'down2', 'Function', 'b.ts', undefined]]),
      },
    });
    expect(await knExpandNode(P, '/work/api', d, node('callers', 'a.up', 'c/a.up'))).toBe(true);
    expect(queryArgs('trace_path').at(-1)).toMatchObject({ function_name: 'a.up', depth: 1, direction: 'inbound' });
    expect(at(d.tree.callers ?? [], 0).children?.map((c) => c.qn)).toEqual(['b.up2']);
    expect(await knExpandNode(P, '/work/api', d, node('callees', 'a.down', 'e/a.down'))).toBe(true);
    expect(queryArgs('trace_path').at(-1)).toMatchObject({ direction: 'outbound' });
    expect(at(d.tree.callees ?? [], 0).children?.map((c) => c.qn)).toEqual(['b.down2']);
    tools({ trace_path: { error: 'gone' } });
    expect(await knExpandNode(P, '/work/api', d, node('callers', 'a.up', 'c/a.up'))).toBe(false);
    tools({ trace_path: { status: 'ambiguous', suggestions: [] } });
    expect(await knExpandNode(P, '/work/api', d, node('callers', 'a.up', 'c/a.up'))).toBe(false);
  });

  test('a tree that went away while the step was asked for stays away', async () => {
    const d = trace();
    d.tree = null;
    tools({ trace_path: { callers: table([['b.up2', 'up2', 'Function', 'b.ts', 1]]) } });
    expect(await knExpandNode(P, '/work/api', d, partly<TraceNode>({ side: 'callers', qn: 'a.up', id: 'c/a.up' }))).toBe(true);
    expect(d.tree).toBeNull();
  });
});
