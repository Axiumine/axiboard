// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The symbol panel of the Node Knowledge tab (symbol.tsx) in the cases its test does not draw: a source with no text, the
// names that call and are called, the places a symbol can be in, its outline, and the panel's own reading.
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import * as ExploreState from './explore-state';
import type { SearchView, SymbolState } from './explore-state';
import { KnNames, KnSource, KnSymbolPanel } from './symbol';
import * as StateModule from './state';
import { at, knowledgeHarness, project, settle } from './knowledge.scenarios';
import { pick } from '../../../../testing/dom-query';
import type { Outline } from '../../../../shared/src/knowledge-model';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const P = project();

const snippet = (extra: Record<string, unknown> = {}) => ({
  qn: 'x.a',
  name: 'a',
  label: 'Function',
  file: '/work/api/src/a.ts',
  start: 4,
  end: 9,
  source: 'one\ntwo\n',
  sourceMode: 'full',
  callers: 2,
  callees: 0,
  callerNames: ['up', 'up2'],
  calleeNames: [],
  ...extra,
});
const outline = (items: Outline['items']): Outline => ({ file: 'src/a.ts', items, total: items.length, hasMore: false, nextOffset: null, docs: [] });
const d = (symbol: Partial<SymbolState> | null): SearchView => ({
  kind: 'symbols',
  query: '',
  label: '',
  meaning: false,
  namePattern: '',
  filePattern: '',
  regex: false,
  results: null,
  loading: false,
  error: null,
  symbol: symbol ? { qn: 'x.a', data: null, loading: false, error: null, outline: null, ...symbol } : null,
});
const panel = (view: SearchView) => render(<KnSymbolPanel project={P} folder="/work/api" d={view} />);

describe('the source and the names', () => {
  test('a source without text is one empty line; the line numbers start where the symbol does; the last line break is no line', () => {
    const empty = render(<KnSource source={undefined} />).container;
    expect(empty.querySelectorAll('.kn-src-line')).toHaveLength(1);
    expect(empty.querySelector('.kn-src-no')?.textContent).toBe('1');
    const lines = render(<KnSource source={'a\n\nb\n'} start={7} />).container;
    expect([...lines.querySelectorAll('.kn-src-line')].map((l) => l.textContent)).toEqual(['7a', '8 ', '9b']);
    expect(render(<KnSource source="a" start={0} />).container.querySelector('.kn-src-no')?.textContent).toBe('1');
  });

  test('no names say None; at most forty are listed, apart by a dot, and each can be opened', () => {
    expect(render(<KnNames names={[]} kind="in" onName={vi.fn()} />).container.textContent).toBe('None');
    const onName = vi.fn();
    const names = Array.from({ length: 45 }, (_, i) => `n${i}`);
    const { container } = render(<KnNames names={names} kind="out" onName={onName} />);
    expect(container.querySelectorAll('.kn-sym-link')).toHaveLength(40);
    expect(container.querySelectorAll('.kn-arrow')).toHaveLength(39);
    fireEvent.click(pick(container, '[data-kn-name="n3"]'));
    expect(onName).toHaveBeenCalledWith('n3');
  });
});

describe('the panel', () => {
  test('without a symbol there is no panel', () => {
    expect(panel(d(null)).container.innerHTML).toBe('');
  });

  test('a failure and a choice between symbols; Close takes the panel away and draws the tab again', () => {
    const redraw = vi.spyOn(StateModule.knTabHooks, 'render').mockImplementation(() => undefined);
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    const failed = d({ error: 'no such symbol' });
    expect(panel(failed).container.querySelector('.kn-notice-error')?.textContent).toBe('no such symbol');
    const open = vi.spyOn(ExploreState, 'knOpenSymbolPanel').mockImplementation(() => undefined);
    const ambiguous = panel(
      d({
        ambiguity: {
          message: 'Pick one',
          suggestions: [
            { qn: 'x.a', name: 'a', label: null, file: null, start: null, end: null },
            { qn: 'y.a', name: 'a', label: null, file: null, start: null, end: null },
          ],
        },
      }),
    );
    expect(ambiguous.container.querySelector('.ws-help')?.textContent).toBe('Pick one');
    fireEvent.click(at(ambiguous.container.querySelectorAll('.kn-result'), 1));
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'y.a');
    const view = d({ error: 'x' });
    const closing = panel(view);
    fireEvent.click(pick(closing.container, '[data-kn-act="close-symbol"]'));
    expect(view.symbol).toBeNull();
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test('a symbol being read says so, and is not read again by a second draw', () => {
    h.answers.knowledgeQuery = () => new Promise(() => undefined);
    const reading = panel(d({ loading: true }));
    expect(reading.container.querySelector('.kn-loading')?.textContent).toBe('Reading a…');
    expect(h.calls).toEqual([]);
  });

  test('a symbol that is not read yet is read when the panel is drawn, and the panel draws it; a symbol replaced meanwhile is not drawn', async () => {
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_code_snippet' ? { qualified_name: 'x.a', file_path: 'src/a.ts', source: 'code' } : { file_path: 'src/a.ts', cols: ['qn', 'name'], rows: [['x.a', 'a']], total: 1 });
    const view = d({});
    const first = panel(view);
    expect(first.container.querySelector('.kn-loading')?.textContent).toBe('Reading a…');
    await settle();
    expect(first.container.querySelector('.kn-symbol-title')?.textContent).toBe('a');
    const replaced = d({});
    const second = panel(replaced);
    replaced.symbol = { qn: 'z', data: null, loading: false, error: null, outline: null };
    await settle();
    expect(second.container.querySelector('.kn-loading')).not.toBeNull();
    const gone = d({});
    const third = panel(gone);
    third.unmount();
    await settle();
  });

  test('the symbol: its kind, where it is (relative to the folder, a line or a stretch), its callers and callees, its source and its outline', () => {
    const view = d({
      data: snippet(),
      outline: outline([
        { qn: 'x.a', name: 'a', label: 'Function', file: null, start: 4, end: null },
        { qn: 'x.b', name: 'b', label: null, file: null, start: null, end: null },
      ]),
    });
    const { container } = panel(view);
    expect(container.querySelector('.kn-symbol-where')?.textContent).toBe('src/a.ts:4-9');
    expect(container.querySelector('.kn-label')?.textContent).toBe('Function');
    expect(at(container.querySelectorAll('.kn-symbol-links b'), 0).textContent).toBe('Called by 2');
    expect(container.querySelector('[data-kn-outline="0"]')?.className).toContain('current');
    expect(container.querySelector('[data-kn-outline="1"]')?.className).not.toContain('current');
    expect(container.querySelector('[data-kn-outline="1"] .kn-result-where')?.textContent).toBe('');
    expect(container.querySelector('.kn-outline summary')?.textContent).toBe('Outline of the file · 2');
    expect(container.querySelector('.kn-src-no')?.textContent).toBe('4');
  });

  test('a symbol with a single line, with no line, with no file, with a file outside the folder, without a kind, from an outline source; no outline items are no outline', () => {
    const where = (extra: Record<string, unknown>) => panel(d({ data: snippet(extra) })).container.querySelector('.kn-symbol-where')?.textContent;
    expect(where({ start: 4, end: 4 })).toBe('src/a.ts:4');
    expect(where({ start: 4, end: null })).toBe('src/a.ts:4');
    expect(where({ start: null, end: null })).toBe('src/a.ts');
    expect(where({ file: null })).toBe('');
    expect(where({ file: '/elsewhere/b.ts', start: null })).toBe('/elsewhere/b.ts');
    const bare = panel(d({ data: snippet({ label: null, sourceMode: 'outline' }), outline: outline([]) })).container;
    expect(bare.querySelector('.kn-symbol-title + .kn-label')).toBeNull();
    expect(bare.querySelector('.kn-src-no')?.textContent).toBe('1');
    expect(bare.querySelector('.kn-outline')).toBeNull();
  });

  test('Trace opens the Trace view on the symbol, Open in Files opens its file at its line, a name opens its own panel', () => {
    const trace = vi.spyOn(ExploreState, 'knOpenTrace').mockImplementation(() => undefined);
    const files = vi.spyOn(StateModule, 'knOpenInFiles').mockImplementation(() => Promise.resolve());
    const open = vi.spyOn(ExploreState, 'knOpenSymbolPanel').mockImplementation(() => undefined);
    const { container } = panel(d({ data: snippet() }));
    fireEvent.click(pick(container, '[data-kn-act="trace-symbol"]'));
    expect(trace).toHaveBeenCalledWith(P, '/work/api', 'x.a', 'a');
    fireEvent.click(pick(container, '[data-kn-act="open-symbol"]'));
    expect(files).toHaveBeenCalledWith(P, '/work/api', '/work/api/src/a.ts', 4);
    fireEvent.click(pick(container, '[data-kn-name="up2"]'));
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'up2');
  });
});
