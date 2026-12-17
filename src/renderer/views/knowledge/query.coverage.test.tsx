// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Query view (query.tsx) in the cases its golden does not draw: the query read from the editor or
// the box, the next page of rows, the saved queries, the schema read when the Overview did not, and what a run
// does while the view is on screen or gone.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { KnowledgeQuery, knQueryState, knRunQuery } from './query';
import type { QueryView } from './query';
import { knState, knViewData } from './state';
import { knowledgeHarness, project, renderKnowledgeView, settle, status } from './knowledge.scenarios';
import { KnowledgeModel } from './knowledge.scenarios';

const h = knowledgeHarness();
const P = project();
const w = window as unknown as Record<string, unknown>;
const table = (rows: unknown[][], extra: Record<string, unknown> = {}) => ({ columns: ['name', 'n'], rows, total: rows.length, ...extra });
const queries = () => h.calls.filter(c => c[0] === 'knowledgeQuery' && c[1][2] === 'query_graph').map(c => c[1][3] as Record<string, unknown>);

afterEach(() => { Reflect.deleteProperty(w, 'createEditableViewer'); });

describe('running the query', () => {
  const state = (init: Partial<QueryView> = {}): QueryView => {
    const d = knQueryState(knState(P), '/work/api');
    return Object.assign(d, init);
  };

  test('an empty query asks nothing; the first example is the one a new view starts with', async () => {
    const d = state({ text: '   ' });
    await knRunQuery(P, '/work/api', d);
    expect(h.calls).toEqual([]);
    expect(knQueryState(knState(project()), '/f').text).toBe(KnowledgeModel.CYPHER_EXAMPLES[0]?.query);
  });

  test('rows are asked from the start, then from where the last page ended and added to it; an error is kept', async () => {
    const d = state({ text: ' MATCH (n) RETURN n ', graph: 'missed' });
    h.answers.knowledgeQuery = () => table([['a', 1], ['b', 2]], { has_more: true, total: 3 });
    await knRunQuery(P, '/work/api', d);
    expect(queries()[0]).toEqual({ query: 'MATCH (n) RETURN n', graph: 'missed', max_rows: 200, offset: 0 });
    h.answers.knowledgeQuery = () => table([['c', 3]], { total: 3 });
    await knRunQuery(P, '/work/api', d, { more: true });
    expect(queries()[1]).toMatchObject({ offset: 2 });
    expect(d.result?.rows).toHaveLength(3);
    await knRunQuery(P, '/work/api', d, { more: true });
    expect(queries()[2]).toMatchObject({ offset: 3 });
    d.result = null;
    await knRunQuery(P, '/work/api', d, { more: true });
    expect(queries()[3]).toMatchObject({ offset: 0 });
    h.answers.knowledgeQuery = () => ({ error: 'syntax error' });
    await knRunQuery(P, '/work/api', d);
    expect(d.error).toBe('syntax error');
    expect(d.loading).toBe(false);
  });
});

describe('the view with a textarea', () => {
  const settled = async () => {
    knState(P).status = status();
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    return view;
  };

  test('what is typed is the query; Run asks, with the first rows, a cut-short answer, and More for the rest', async () => {
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'query_graph' ? table([['a', { x: 1 }], ['b', null]], { has_more: true, total: 1, truncated: true }) : {});
    const view = await settled();
    const box = view.container.querySelector('textarea') as HTMLTextAreaElement;
    expect(view.container.querySelector('.kn-empty')?.textContent).toMatch(/^Ask the graph in Cypher/);
    fireEvent.change(box, { target: { value: 'MATCH (n) RETURN n.name, n.n' } });
    fireEvent.click(view.container.querySelector('[data-kn-act="run"]') as HTMLElement);
    await settle();
    expect(queries()[0]).toMatchObject({ query: 'MATCH (n) RETURN n.name, n.n' });
    expect(view.container.querySelector('.kn-results-meta')?.textContent).toBe('2 of 1 row · cut short');
    expect(view.container.querySelectorAll('tbody tr')).toHaveLength(2);
    h.answers.knowledgeQuery = () => table([['c', 3]], { total: 3 });
    fireEvent.click(view.container.querySelector('[data-kn-act="more"]') as HTMLElement);
    await settle();
    expect(view.container.querySelector('.kn-results-meta')?.textContent).toBe('3 of 3 rows');
    expect(view.container.querySelector('[data-kn-act="more"]')).toBeNull();
  });

  test('a run in progress says so; no rows say so; an error is the answer; the key Cmd+Enter runs', async () => {
    h.answers.knowledgeQuery = () => table([]);
    const view = await settled();
    const slot = view.container.querySelector('[data-kn-editor]') as HTMLElement;
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    slot.querySelector('textarea')?.dispatchEvent(key({ key: 'Enter' }));
    expect(queries()).toHaveLength(0);
    const meta = key({ key: 'Enter', metaKey: true });
    act(() => { slot.querySelector('textarea')?.dispatchEvent(meta); });
    expect(meta.defaultPrevented).toBe(true);
    expect(view.container.querySelector('.kn-loading')?.textContent).toBe('Running…');
    await settle();
    expect(view.container.querySelector('.kn-empty')?.textContent).toBe('No rows.');
    slot.querySelector('textarea')?.dispatchEvent(key({ key: 'Enter', ctrlKey: true }));
    await settle();
    expect(queries()).toHaveLength(2);
    h.answers.knowledgeQuery = () => ({ error: 'bad query' });
    fireEvent.click(view.container.querySelector('[data-kn-act="run"]') as HTMLElement);
    await settle();
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('bad query');
  });

  test('a view that went away while the query ran is not painted again', async () => {
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () => new Promise((resolve) => { waiting.push(() => { resolve(table([['a', 1]])); }); });
    const view = await settled();
    fireEvent.click(view.container.querySelector('[data-kn-act="run"]') as HTMLElement);
    view.container.remove();
    waiting.forEach(done => { done(); });
    await settle();
    expect(view.container.querySelector('.kn-table')).toBeNull();
  });

  test('the graph is picked, an example is chosen, a schema chip is added to the query', async () => {
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_graph_schema' ? { node_labels: [{ label: 'Function', count: 3 }], edge_types: [{ type: 'CALLS', count: 7 }] } : table([]));
    const view = await settled();
    await settle();
    const box = () => view.container.querySelector('textarea') as HTMLTextAreaElement;
    const select = () => view.container.querySelector('[data-kn-field="example"]') as HTMLSelectElement;
    fireEvent.change(select(), { target: { value: 'e1' } });
    expect(box().value).toBe(KnowledgeModel.CYPHER_EXAMPLES[1]?.query);
    fireEvent.change(select(), { target: { value: '' } });
    expect(box().value).toBe(KnowledgeModel.CYPHER_EXAMPLES[1]?.query);
    fireEvent.change(select(), { target: { value: 'x9' } });
    fireEvent.click(view.container.querySelector('[data-kn-insert=":Function"]') as HTMLElement);
    expect(box().value).toMatch(/:Function$/);
    fireEvent.click(view.container.querySelector('[data-kn-insert="[:CALLS]"]') as HTMLElement);
    expect(box().value).toMatch(/:Function\[:CALLS]$/);
    fireEvent.click(view.container.querySelector('[data-kn-graph="missed"]') as HTMLElement);
    expect(view.container.querySelector('[data-kn-graph="missed"]')?.className).toContain('active');
    fireEvent.click(view.container.querySelector('[data-kn-graph="code"]') as HTMLElement);
    expect(view.container.querySelector('[data-kn-graph="code"]')?.className).toContain('active');
  });

  test('the schema is read without the folder\'s index date when the status is not there', async () => {
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_graph_schema' ? { node_labels: [{ label: 'Class', count: 1 }], edge_types: [] } : {});
    knState(P).status = null;
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    expect(view.container.querySelector('[data-kn-insert=":Class"]')).not.toBeNull();
    expect(knViewData(knState(P), 'overview', '/work/api')).toMatchObject({ generation: '' });
  });

  test('the schema is read when the Overview has none, once, and the view draws it; one that is already being read is not asked again', async () => {
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_graph_schema' ? { node_labels: [{ label: 'Class', count: 1 }], edge_types: [] } : {});
    const view = await settled();
    await settle();
    expect(view.container.querySelector('[data-kn-insert=":Class"]')).not.toBeNull();
    expect(h.calls.filter(c => c[1][2] === 'get_graph_schema')).toHaveLength(1);
    view.unmount();
    const data = knViewData(knState(P), 'overview', '/work/api');
    Object.assign(data, { schema: null, loading: true });
    const before = h.calls.length;
    await settled();
    expect(h.calls).toHaveLength(before);
  });

  test('a schema that arrives while a query name is being typed does not take the form away', async () => {
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () => new Promise((resolve) => { waiting.push(() => { resolve({ node_labels: [{ label: 'Class', count: 1 }] }); }); });
    const view = await settled();
    fireEvent.click(view.container.querySelector('[data-kn-act="save"]') as HTMLElement);
    waiting.forEach(done => { done(); });
    await settle();
    expect(view.container.querySelector('[data-kn-field="save-name"]')).not.toBeNull();
    expect(view.container.querySelector('[data-kn-insert=":Class"]')).toBeNull();
  });
});

describe('the saved queries', () => {
  const saved = [{ name: 'mine', query: 'MATCH (n) RETURN n' }, { name: 'other', query: 'MATCH (m) RETURN m' }];
  const draw = async (withSaved = true) => {
    const s = status();
    s.settings = { enabled: true, ...(withSaved ? { savedQueries: saved } : {}) };
    knState(P).status = s;
    knState(P).views.overview = { '/work/api': { schema: { labels: [], edges: [], adr: false }, arch: null, generation: 'x' } };
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    return view;
  };

  test('are listed under their own heading, with a button to forget; a saved one is chosen like an example', async () => {
    const view = await draw();
    expect(view.container.querySelectorAll('optgroup option')).toHaveLength(2);
    fireEvent.change(view.container.querySelector('[data-kn-field="example"]') as HTMLElement, { target: { value: 's1' } });
    expect((view.container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('MATCH (m) RETURN m');
    expect((await draw(false)).container.querySelector('[data-kn-act="forget"]')).toBeNull();
  });

  test('a name is asked for, the query kept with it (a name already there is replaced), and the list given back by CBM is the new one', async () => {
    const view = await draw();
    fireEvent.click(view.container.querySelector('[data-kn-act="save"]') as HTMLElement);
    expect(document.activeElement).toBe(view.container.querySelector('[data-kn-field="save-name"]'));
    fireEvent.change(view.container.querySelector('[data-kn-field="save-name"]') as HTMLElement, { target: { value: ' mine ' } });
    fireEvent.change(view.container.querySelector('textarea') as HTMLElement, { target: { value: 'MATCH (z) RETURN z' } });
    h.answers.setKnowledgeSettings = (_p, args) => ({ settings: { savedQueries: (args as { savedQueries: unknown[] }).savedQueries } });
    fireEvent.click(view.container.querySelector('[data-kn-act="save-ok"]') as HTMLElement);
    await settle();
    expect(h.calls.find(c => c[0] === 'setKnowledgeSettings')?.[1][1]).toEqual({ savedQueries: [saved[1], { name: 'mine', query: 'MATCH (z) RETURN z' }] });
    expect(knState(P).status?.settings?.savedQueries).toHaveLength(2);
    expect(view.container.querySelector('[data-kn-field="save-name"]')).toBeNull();
  });

  test('with no name typed the start of the query names it; an error is told and the name stays asked for; Cancel goes back', async () => {
    const view = await draw(false);
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text) => { alerts.push(String(text)); });
    fireEvent.click(view.container.querySelector('[data-kn-act="save"]') as HTMLElement);
    h.answers.setKnowledgeSettings = () => ({ error: 'read-only' });
    fireEvent.click(view.container.querySelector('[data-kn-act="save-ok"]') as HTMLElement);
    await settle();
    expect(alerts).toEqual(['read-only']);
    const sent = h.calls.find(c => c[0] === 'setKnowledgeSettings')?.[1][1] as { savedQueries: { name: string }[] };
    expect(sent.savedQueries[0]?.name).toMatch(/^MATCH/);
    expect(view.container.querySelector('[data-kn-field="save-name"]')).not.toBeNull();
    fireEvent.click(view.container.querySelector('[data-kn-act="save-cancel"]') as HTMLElement);
    expect(view.container.querySelector('[data-kn-act="save"]')).not.toBeNull();
  });

  test('a saved query that is picked can be forgotten; an example or nothing picked is not; an error is told', async () => {
    const view = await draw();
    const forget = () => view.container.querySelector('[data-kn-act="forget"]') as HTMLElement;
    h.answers.setKnowledgeSettings = (_p, args) => ({ settings: { savedQueries: (args as { savedQueries: unknown[] }).savedQueries } });
    fireEvent.click(forget());
    await settle();
    expect(h.calls.filter(c => c[0] === 'setKnowledgeSettings')).toHaveLength(0);
    fireEvent.change(view.container.querySelector('[data-kn-field="example"]') as HTMLElement, { target: { value: 'e0' } });
    fireEvent.click(forget());
    await settle();
    expect(h.calls.filter(c => c[0] === 'setKnowledgeSettings')).toHaveLength(0);
    fireEvent.change(view.container.querySelector('[data-kn-field="example"]') as HTMLElement, { target: { value: 's0' } });
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text) => { alerts.push(String(text)); });
    h.answers.setKnowledgeSettings = () => ({ error: 'locked' });
    fireEvent.click(forget());
    await settle();
    expect(alerts).toEqual(['locked']);
    h.answers.setKnowledgeSettings = (_p, args) => ({ settings: { savedQueries: (args as { savedQueries: unknown[] }).savedQueries } });
    fireEvent.click(forget());
    await settle();
    expect(knState(P).status?.settings?.savedQueries).toEqual([saved[1]]);
  });

  test('a saved query forgotten after the status went away is forgotten all the same', async () => {
    const view = await draw();
    fireEvent.change(view.container.querySelector('[data-kn-field="example"]') as HTMLElement, { target: { value: 's0' } });
    knState(P).status = null;
    h.answers.setKnowledgeSettings = () => ({ settings: {} });
    fireEvent.click(view.container.querySelector('[data-kn-act="forget"]') as HTMLElement);
    await settle();
    expect(h.calls.filter(c => c[0] === 'setKnowledgeSettings')).toHaveLength(1);
    expect(knState(P).status).toBeNull();
    expect(view.container.querySelector('[data-kn-act="forget"]')).toBeNull();
  });

  test('a status that is not there yet has no list, and saving still names the query', async () => {
    knState(P).status = null;
    knState(P).views.overview = { '/work/api': { schema: { labels: [], edges: [], adr: false }, arch: null, generation: 'x' } };
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    fireEvent.click(view.container.querySelector('[data-kn-act="save"]') as HTMLElement);
    h.answers.setKnowledgeSettings = () => ({ settings: {} });
    fireEvent.click(view.container.querySelector('[data-kn-act="save-ok"]') as HTMLElement);
    await settle();
    expect(knState(P).status).toBeNull();
  });
});

describe('the view with the app\'s editor', () => {
  test('an editor that could not be made leaves no box: an example is only the data', async () => {
    w.createEditableViewer = () => undefined;
    knState(P).status = status();
    knState(P).views.overview = { '/work/api': { schema: { labels: [], edges: [], adr: false }, arch: null, generation: 'x' } };
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    expect(view.container.querySelector('textarea')).toBeNull();
    fireEvent.change(view.container.querySelector('[data-kn-field="example"]') as HTMLElement, { target: { value: 'e1' } });
    expect(knViewData(knState(P), 'query', '/work/api')).toMatchObject({ text: KnowledgeModel.CYPHER_EXAMPLES[1]?.query });
  });

  type Options = { wrap: boolean; statusBar: boolean; onChange: () => void };
  function fakeEditor() {
    const made: { host: HTMLElement; text: string; name: string; options: Options; editor: Record<string, unknown> }[] = [];
    let doc = '';
    w.createEditableViewer = (host: HTMLElement, text: string, name: string, options: Options) => {
      doc = text;
      const editor = {
        state: { get doc() { return { toString: () => doc, length: doc.length }; }, replaceSelection: (t: string) => ({ replace: t }) },
        dispatch: vi.fn((spec: { changes?: { insert: string }; replace?: string }) => { if (spec.changes) doc = spec.changes.insert; else if (spec.replace) doc += spec.replace; }),
        focus: vi.fn(),
        destroy: vi.fn(),
      };
      made.push({ host, text, name, options, editor });
      return editor;
    };
    return made;
  }

  test('is made once with the query, without its status bar; typing in it is the query; an example replaces it; a chip adds to it and takes the focus', async () => {
    const made = fakeEditor();
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_graph_schema' ? { node_labels: [{ label: 'Function', count: 3 }], edge_types: [] } : table([['a', 1]]));
    knState(P).status = status();
    knState(P).views.overview = { '/work/api': { schema: { labels: [{ label: 'Function', count: 3 }], edges: [], adr: false }, arch: null, generation: 'x' } };
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ name: 'query.cypher', options: { wrap: true, statusBar: false } });
    expect(view.container.querySelector('textarea')).toBeNull();
    fireEvent.change(view.container.querySelector('[data-kn-field="example"]') as HTMLElement, { target: { value: 'e2' } });
    const insert = KnowledgeModel.CYPHER_EXAMPLES[2]?.query;
    expect((made[0]?.editor.dispatch as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({ changes: { from: 0, insert } });
    fireEvent.click(view.container.querySelector('[data-kn-insert=":Function"]') as HTMLElement);
    expect(made[0]?.editor.focus).toHaveBeenCalledTimes(1);
    fireEvent.click(view.container.querySelector('[data-kn-act="run"]') as HTMLElement);
    await settle();
    expect(queries().at(-1)?.query).toMatch(/:Function$/);
    act(() => { made[0]?.options.onChange(); });
  });

  test('is destroyed with the page, and an editor that could not be made leaves nothing to destroy', async () => {
    const made = fakeEditor();
    knState(P).status = status();
    knState(P).views.overview = { '/work/api': { schema: { labels: [], edges: [], adr: false }, arch: null, generation: 'x' } };
    const view = renderKnowledgeView(KnowledgeQuery);
    await settle();
    expect(made[0]?.editor.destroy).not.toHaveBeenCalled();
    view.unmount();
    await Promise.resolve();
    expect(made[0]?.editor.destroy).toHaveBeenCalledTimes(1);
    w.createEditableViewer = () => undefined;
    renderKnowledgeView(KnowledgeQuery).unmount();
    await Promise.resolve();
  });
});
