// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Search view (search.tsx) in the cases its golden does not draw: the answers of a search in the
// code (one match or several, the text outside any symbol, more), the words with no symbol but a meaning, the search that
// starts on its own, the panel of a symbol opened beside the results, and what the form sends.
import { fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { KnowledgeSearch } from './search';
import { pageDeps } from './page-deps';
import * as StateModule from './state';
import { knSearchState, knState } from './state';
import { knowledgeHarness, project, renderKnowledgeView, settle } from './knowledge.scenarios';

const h = knowledgeHarness();
const P = project();
const rows = (cols: string[], data: unknown[][]) => ({ cols, rows: data });
const queries = (tool: string) => h.calls.filter(c => c[0] === 'knowledgeQuery' && c[1][2] === tool).map(c => c[1][3] as Record<string, unknown>);
const data = () => knSearchState(knState(P), '/work/api');
const search = async (init: Record<string, unknown> = {}) => {
  Object.assign(data(), init);
  const view = renderKnowledgeView(KnowledgeSearch);
  await settle();
  return view;
};
const submit = async (view: { container: HTMLElement }) => {
  fireEvent.submit(view.container.querySelector('form') as HTMLElement);
  await settle();
};

describe('a search in the code', () => {
  const code = (extra: Record<string, unknown> = {}) => ({
    ...rows(['qn', 'name', 'file', 'matches'], [['x.a', 'a', 'a.ts', ['m1']], ['x.b', 'b', 'b.ts', ['m1', 'm2']], ['x.c', 'c', 'c.ts', undefined]]),
    raw_matches: rows(['file', 'line', 'content'], [['r.ts', 3, '  const x = 1;  ']]), total_results: 3, total_grep_matches: 4, ...extra,
  });

  test('the symbols that hold the text with their matches, the lines outside any symbol, and a click on each', async () => {
    h.answers.knowledgeQuery = () => code();
    const open = vi.spyOn(StateModule, 'knOpenInFiles').mockImplementation(() => Promise.resolve());
    const view = await search({ kind: 'code', query: 'const' });
    await submit(view);
    expect(view.container.querySelector('.kn-results-meta')?.textContent).toBe('3 symbols hold 4 matches');
    expect([...view.container.querySelectorAll('.kn-result-meta')].map(e => e.textContent)).toEqual(['1 match', '2 matches']);
    expect(view.container.querySelector('[data-kn-raw="0"] .kn-result-name')?.textContent).toBe('const x = 1;');
    expect(view.container.textContent).toContain('Outside any symbol');
    fireEvent.click(view.container.querySelector('[data-kn-raw="0"]') as HTMLElement);
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'r.ts', 3);
    fireEvent.click(view.container.querySelector('[data-kn-result="0"]') as HTMLElement);
    expect(knSearchState(knState(P), '/work/api').symbol).toMatchObject({ qn: 'x.a' });
  });

  test('one symbol with one match reads in the singular; More asks for the next page; nothing found says so', async () => {
    h.answers.knowledgeQuery = () => code({ ...rows(['qn', 'name', 'file'], [['x.a', 'a', 'a.ts']]), raw_matches: rows(['file', 'line', 'content'], []), total_results: 1, total_grep_matches: 1, has_more: true, next_offset: 20 });
    const view = await search({ kind: 'code', query: 'const' });
    await submit(view);
    expect(view.container.querySelector('.kn-results-meta')?.textContent).toBe('1 symbol hold 1 match');
    expect(view.container.textContent).not.toContain('Outside any symbol');
    fireEvent.click(view.container.querySelector('[data-kn-act="more"]') as HTMLElement);
    await settle();
    expect(queries('search_code').at(-1)).toMatchObject({ result_offset: 20 });
    h.answers.knowledgeQuery = () => code({ ...rows(['qn', 'name'], []), raw_matches: rows(['file', 'line', 'content'], []), total_results: 0, total_grep_matches: 0 });
    fireEvent.change(view.container.querySelector('[data-kn-field="query"]') as HTMLElement, { target: { value: 'nothing' } });
    await submit(view);
    expect(view.container.querySelector('.kn-empty')?.textContent).toContain('Nothing found. The graph leaves out the files Git ignores, such as .env');
  });

  test('nothing found in the code: the same search opens in the Files tab, over the ignored files too', async () => {
    h.answers.knowledgeQuery = () => code({ ...rows(['qn', 'name'], []), raw_matches: rows(['file', 'line', 'content'], []), total_results: 0, total_grep_matches: 0 });
    const open = vi.spyOn(pageDeps, 'openFilesSearch').mockImplementation(() => undefined);
    const view = await search({ kind: 'code', query: ' API_KEY ', regex: true, filePattern: ' *.env ' });
    await submit(view);
    fireEvent.click(view.container.querySelector('[data-kn-act="search-ignored"]') as HTMLElement);
    expect(open).toHaveBeenCalledWith(P, { root: '/work/api', include: '*.env', find: { query: 'API_KEY', isRegex: true, includeIgnored: true } });
  });

  test('the regular expression and the file pattern are read from the form', async () => {
    h.answers.knowledgeQuery = () => code();
    const view = await search({ kind: 'code', query: 'foo.*', regex: false, filePattern: '' });
    fireEvent.click(view.container.querySelector('[data-kn-field="regex"]') as HTMLElement);
    fireEvent.change(view.container.querySelector('[data-kn-field="filePattern"]') as HTMLElement, { target: { value: 'src/**' } });
    await submit(view);
    expect(queries('search_code')[0]).toMatchObject({ pattern: 'foo.*', regex: true, file_pattern: 'src/**' });
  });
});

describe('a search by symbol', () => {
  test('the words close in meaning when no symbol is named after them, or after the symbols that are', async () => {
    const symbols = (items: unknown[][], semantic: unknown[][]) => ({
      ...rows(['qn', 'name', 'file'], items), semantic: rows(['qn', 'name', 'file'], semantic), total: items.length, has_more: true, search_mode: 'bm25',
    });
    h.answers.knowledgeQuery = () => symbols([], [['x.s', 's', 's.ts']]);
    const view = await search({ query: 'parse config', meaning: true });
    await submit(view);
    expect(view.container.textContent).not.toContain('Nothing found.');
    expect(view.container.textContent).toContain('Close in meaning');
    expect(view.container.querySelector('.kn-results-meta')?.textContent).toBe('0 found · bm25');
    h.answers.knowledgeQuery = () => symbols([], []);
    await submit(view);
    expect(view.container.textContent).toContain('Nothing found.');
    h.answers.knowledgeQuery = () => symbols([['x.a', 'a', 'a.ts']], [['x.s', 's', 's.ts']]);
    await submit(view);
    expect(view.container.querySelectorAll('[data-kn-result]')).toHaveLength(2);
    fireEvent.click(view.container.querySelector('[data-kn-result="s0"]') as HTMLElement);
    expect(data().symbol).toMatchObject({ qn: 'x.s' });
  });

  test('Symbols and Code switch the form, keep what was typed, and ask again when there is something to ask', async () => {
    h.answers.knowledgeQuery = () => ({ ...rows(['qn', 'name'], []), total: 0 });
    const view = await search({ query: '' });
    fireEvent.click(view.container.querySelector('[data-kn-kind="symbols"]') as HTMLElement);
    expect(h.calls).toEqual([]);
    fireEvent.click(view.container.querySelector('[data-kn-kind="code"]') as HTMLElement);
    await settle();
    expect(data().kind).toBe('code');
    expect(view.container.querySelector('[data-kn-field="regex"]')).not.toBeNull();
    expect(h.calls).toEqual([]);
    fireEvent.change(view.container.querySelector('[data-kn-field="query"]') as HTMLElement, { target: { value: 'word' } });
    fireEvent.click(view.container.querySelector('[data-kn-kind="symbols"]') as HTMLElement);
    await settle();
    expect(queries('search_graph')[0]).toMatchObject({ query: 'word' });
  });

  test('a search that starts on its own runs once; an error is the answer; the view going away while it runs paints nothing', async () => {
    h.answers.knowledgeQuery = () => ({ error: 'index busy' });
    const view = await search({ query: 'q', autorun: true });
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('index busy');
    expect(data().autorun).toBe(false);
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () => new Promise((resolve) => { waiting.push(() => { resolve(rows(['qn', 'name'], [['x.a', 'a']])); }); });
    fireEvent.submit(view.container.querySelector('form') as HTMLElement);
    view.container.remove();
    waiting.forEach(done => { done(); });
    await settle();
    expect(view.container.querySelector('[data-kn-result]')).toBeNull();
  });

  test('the box has the focus with its cursor at the end, unless a symbol is shown beside the results', async () => {
    const plain = await search({ query: 'hello', symbol: null });
    const input = plain.container.querySelector('[data-kn-field="query"]') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(5);
    plain.unmount();
    h.answers.knowledgeQuery = () => ({ error: 'x' });
    const withSymbol = await search({ symbol: { qn: 'x.a', data: null, loading: false, error: 'gone', outline: null } });
    expect(withSymbol.container.querySelector('.kn-split--open')).not.toBeNull();
    expect(withSymbol.container.querySelector('[data-kn-symbol] .kn-notice-error')?.textContent).toBe('gone');
    expect(document.activeElement).not.toBe(withSymbol.container.querySelector('[data-kn-field="query"]'));
  });

  test('the form read for a search by symbol: the kind, the meaning and the name pattern; and a form that lost its fields', async () => {
    h.answers.knowledgeQuery = () => ({ ...rows(['qn', 'name'], []), total: 0 });
    const view = await search({ query: 'x' });
    fireEvent.change(view.container.querySelector('[data-kn-field="label"]') as HTMLElement, { target: { value: 'Class' } });
    fireEvent.click(view.container.querySelector('[data-kn-field="meaning"]') as HTMLElement);
    fireEvent.change(view.container.querySelector('[data-kn-field="namePattern"]') as HTMLElement, { target: { value: 'Foo.*' } });
    await submit(view);
    expect(queries('search_graph')[0]).toMatchObject({ query: 'x', label: 'Class', name_pattern: 'Foo.*', semantic_query: ['x'] });
    for (const field of Array.from(view.container.querySelectorAll('[data-kn-field]'))) field.remove();
    await submit(view);
    expect(data()).toMatchObject({ query: '', filePattern: '', label: 'Class' });
  });
});
