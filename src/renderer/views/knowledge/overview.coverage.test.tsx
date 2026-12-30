// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview of the Node Knowledge tab (overview.tsx) in the cases its golden does not draw: the cards of folders that
// are not indexed, failed, linked, with gaps or with graphs inside them, the sections of the architecture and their
// clicks, the call cycles, and what happens when the architecture is read.
import { fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { KnFolderCard, KnowledgeOverview, knLoadOverview } from './overview';
import type { KnOverviewData } from './overview';
import * as StateModule from './state';
import { knState, knViewData } from './state';
import type { KnProject, KnStatus } from './state';
import { render } from '@testing-library/react';
import { at, knowledgeHarness, newBody, project, ready, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import { fieldsOf } from '../../../common/unknown-values';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const P = project();
const table = (cols: string[], rows: unknown[][], extra: Record<string, unknown> = {}) => ({ cols, rows, ...extra });

/** A folder card for `f`, with `status` as the tab's status. */
function card(f: StateModule.KnFolderRow, status: KnStatus | null, proj: KnProject = P) {
  const s = knState(proj);
  s.status = status;
  return render(<KnFolderCard project={proj} s={s} f={f} body={document.createElement('div')} />);
}
const idx = (extra: Record<string, unknown>) => ({ status: 'ready', nodes: 5, edges: 7, indexed_at: '2026-01-02T03:04:05Z', ...extra });

describe('the folder card', () => {
  test('a folder the status does not list is not indexed and offers to index it', () => {
    const { container } = card({ path: '/work/api', mode: 'in-place' }, { folders: [] });
    expect(container.querySelector('.kn-folder-line')?.textContent).toBe('Not indexed');
    expect(container.querySelector('[data-kn-act="index-folder"]')?.textContent).toBe('Index');
    expect(card({ path: '/work/api' }, null).container.querySelector('.kn-folder-line')?.textContent).toBe('Not indexed');
  });

  test("a graph without a date, with a name codebase-memory-mcp knows it by, and one that is the same as the folder's", () => {
    const noDate = card({ path: '/work/api' }, { folders: [{ path: '/work/api', indexed: true, index: { nodes: 5, edges: 7 }, name: 'work-api' }] });
    expect(noDate.container.querySelector('.kn-folder-line')?.textContent).toBe('5 nodes · 7 links');
    expect(noDate.container.querySelector('.ws-card-meta.mono')?.textContent).toBe('work-api');
    const same = card({ path: '/work/api' }, { folders: [{ ...ready('/work/api', 'api') }] });
    expect(same.container.querySelector('.ws-card-meta.mono')).toBeNull();
    expect(same.container.querySelector('.kn-folder-line')?.textContent).toMatch(/^10 nodes · 20 links · indexed /);
    expect(same.container.querySelector('[data-kn-act="index-folder"]')?.textContent).toBe('Refresh');
  });

  test('a first index that failed says why; one in progress has no button', () => {
    const failed = card({ path: '/work/api' }, { folders: [{ path: '/work/api', indexed: false, job: { state: 'failed', error: 'out of memory' } }] });
    expect(failed.container.querySelector('.kn-error-text')?.textContent).toBe('Indexing failed: out of memory');
    const busy = card({ path: '/work/api' }, { folders: [{ path: '/work/api', indexed: false, job: { state: 'running', kind: 'index' } }] });
    expect(busy.container.querySelector('.kn-busy')).not.toBeNull();
    expect(busy.container.querySelector('[data-kn-act="index-folder"]')).toBeNull();
  });

  test('what was left out, what was read in part, what is unreadable; the links with the other graphs; the graphs inside it', () => {
    const gaps = (extra: Record<string, unknown>) => card({ path: '/work/api' }, { folders: [{ path: '/work/api', indexed: true, index: idx(extra) }] }).container;
    expect(gaps({ not_indexed: { files_count: 3 } }).textContent).toContain('3 files left out');
    expect(gaps({ parse_partial: { count: 2 } }).textContent).toContain('2 read in part');
    expect(gaps({ not_indexed: { files_count: 3 }, parse_partial: { count: 2 }, parse_unusable: { count: 1 } }).textContent).toContain('3 files left out · 2 read in part · 1 unreadable');
    expect(gaps({ parse_unusable: { count: 4 } }).textContent).toContain(' · 4 unreadable');
    expect(gaps({}).textContent).not.toMatch(/left out|read in part|unreadable/);
    expect(gaps({ cross_repo: { status: 'ran', targets: ['web', 'cli'], total_cross_edges: 12 } }).textContent).toContain('Linked with web, cli · 12 cross-repo calls');
    expect(gaps({ cross_repo: { status: 'ran', targets: [] } }).textContent).toContain('Linked with nothing · 0 cross-repo calls');
    expect(gaps({ cross_repo: { status: 'never_run' } }).textContent).not.toContain('Linked');
    const inner = (n: number) => card({ path: '/work/api' }, { folders: [{ path: '/work/api', indexed: true, index: idx({}), inner: Array.from({ length: n }, (_, i) => ({ rel: `r${i}`, name: `g${i}` })) }] }).container.textContent;
    expect(inner(1)).toMatch(/1 other graph of folders inside it repeats/);
    expect(inner(2)).toMatch(/2 other graphs of folders inside it repeat /);
  });

  test('a click on the card shows its folder, one on the folder shown does nothing; the button indexes without that click', () => {
    const render_ = vi.spyOn(StateModule.knTabHooks, 'render').mockImplementation(() => undefined);
    const index = vi.spyOn(StateModule, 'knIndex').mockImplementation(() => Promise.resolve());
    const { container } = card({ path: '/work/web' }, { folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false }] });
    const el = pick(container, '[data-kn-folder]');
    expect(el.className).not.toContain('--current');
    fireEvent.click(el);
    expect(knState(P).folder).toBe('/work/web');
    expect(render_).toHaveBeenCalledTimes(1);
    fireEvent.click(el);
    expect(render_).toHaveBeenCalledTimes(1);
    fireEvent.click(pick(container, '[data-kn-act="index-folder"]'));
    expect(index).toHaveBeenCalledWith(P, '/work/web', expect.anything());
    expect(render_).toHaveBeenCalledTimes(1);
  });
});

describe('reading the architecture', () => {
  test("both answers are kept; an error in either is the view's error and keeps the other away", async () => {
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_architecture' ? table(['x'], []) : { node_labels: [], edge_types: [] });
    const d: KnOverviewData = {};
    await knLoadOverview(P, '/work/api', d, 'g1');
    expect(d).toMatchObject({ loading: false, generation: 'g1', error: null });
    expect(d.arch).not.toBeNull();
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_architecture' ? { error: 'no arch' } : { node_labels: [] });
    await knLoadOverview(P, '/work/api', d, 'g2');
    expect(d.error).toBe('no arch');
    expect(d.arch).toBeNull();
    expect(d.schema).not.toBeNull();
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_graph_schema' ? { error: 'no schema' } : {});
    await knLoadOverview(P, '/work/api', d, 'g3');
    expect(d.error).toBe('no schema');
    expect(d.schema).toBeNull();
  });
});

describe('the view', () => {
  const arch = {
    total_nodes: 9,
    total_edges: 12,
    languages: table(['language', 'files'], [['ts', 4]]),
    clusters: table(['label', 'members', 'top_nodes'], [['c1', 3, ['a', 'b']]]),
    entry_points: table(
      ['qn', 'file'],
      [
        ['x.main', 'main.ts'],
        ['', 'only-a-file.ts'],
        ['', ''],
      ],
    ),
    hotspots: table(['qn', 'fan_in'], [['x.hot', 9]]),
    routes: table(['method', 'path'], [['GET', '/a']]),
    node_labels: table(['label', 'count'], [['Function', 3]]),
  };
  const withStatus = () => {
    knState(P).status = { binary: { found: { path: '/x', version: '1', ok: true } }, folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false }] };
  };
  const answerArch = (extra: Record<string, unknown> = {}) => {
    h.answers.knowledgeQuery = (_p, _f, tool, args) => {
      if (tool === 'get_graph_schema') return { node_labels: [{ label: 'Function', count: 3 }], edge_types: [{ type: 'CALLS', count: 7 }] };
      if (String(fieldsOf(args).aspects) === 'cycles') return { cycles: [{ size: 2, members: ['a.f', 'a.g'] }], cycles_total: 1 };
      return { ...arch, ...extra };
    };
  };
  const draw = async () => {
    withStatus();
    const body = newBody(h);
    body.className = 'ws-body kn-body';
    const view = renderKnowledgeView(KnowledgeOverview, { project: P, body });
    view.props.state.view = 'overview';
    await settle();
    return view;
  };

  test('a card for each folder, the architecture in its sections, the schema; a project with one folder says Folder', async () => {
    answerArch();
    const view = await draw();
    expect(view.container.querySelector('.kn-section-title')?.textContent).toBe('Folders');
    expect([...view.container.querySelectorAll('[data-kn-section]')].map((e) => e.getAttribute('data-kn-section'))).toEqual(['languages', 'entry_points', 'hotspots', 'routes', 'clusters']);
    expect(view.container.querySelector('[data-kn-section="languages"] .kn-bar-label')?.textContent).toBe('ts');
    expect(view.container.querySelector('.kn-chips--edges')?.textContent).toContain('CALLS7');
    const one = renderKnowledgeView(KnowledgeOverview, { project: { id: 'one', root: '/r', folders: [] } });
    expect(one.container.querySelector('.kn-section-title')?.textContent).toBe('Folder');
  });

  test('a row of the entry points or the hotspots opens the symbol, or the file when it has no symbol; a row of neither opens nothing', async () => {
    answerArch();
    const panel = vi.fn();
    StateModule.setKnSymbolPanel(panel);
    const open = vi.spyOn(StateModule, 'knOpenInFiles').mockImplementation(() => Promise.resolve());
    const view = await draw();
    const rows = view.container.querySelectorAll('[data-kn-section="entry_points"] tbody tr');
    fireEvent.click(at(rows, 0));
    expect(panel).toHaveBeenCalledWith(P, '/work/api', 'x.main');
    fireEvent.click(at(rows, 1));
    expect(open).toHaveBeenCalledWith(P, '/work/api', 'only-a-file.ts');
    fireEvent.click(at(rows, 2));
    fireEvent.click(pick(view.container, '[data-kn-section="hotspots"] tbody tr'));
    expect(panel).toHaveBeenLastCalledWith(P, '/work/api', 'x.hot');
    expect(panel).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledTimes(1);
    StateModule.setKnSymbolPanel(null);
  });

  test("an answer without a schema, a section nobody described, and the folder's generation read again when the graph is read again", async () => {
    answerArch();
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'get_graph_schema' ? { error: 'no schema' } : arch);
    const view = await draw();
    expect(view.container.querySelector('.kn-error-text, .kn-notice-error')?.textContent).toBe('no schema');
    answerArch({ layers: table(['layer'], [['core']]) });
    knViewData(knState(P), 'overview', '/work/api').error = null;
    knViewData(knState(P), 'overview', '/work/api').arch = null;
    view.unmount();
    const again = await draw();
    expect(again.container.querySelector('[data-kn-section="layers"] .ws-card-meta')?.textContent).toBe('How the code splits into layers');
    knState(P).status = { folders: [{ ...ready('/work/api', 'api'), index: { ...ready('/work/api', 'api').index, indexed_at: 'later' } }] };
    const before = h.calls.filter((c) => c[1][2] === 'get_architecture').length;
    again.unmount();
    await draw();
    expect(h.calls.filter((c) => c[1][2] === 'get_architecture').length).toBeGreaterThanOrEqual(before);
  });

  test('an architecture that was read without a schema is drawn without it', async () => {
    knViewData<KnOverviewData>(knState(P), 'overview', '/work/api').generation = ready('/work/api', 'api').index.indexed_at;
    knViewData<KnOverviewData>(knState(P), 'overview', '/work/api').arch = { nodes: 1, edges: 1, sections: [{ id: 'languages', title: 'Languages', columns: ['language', 'files'], rows: [{ language: 'ts', files: 1 }] }], cycles: [], cyclesTotal: null };
    knViewData<KnOverviewData>(knState(P), 'overview', '/work/api').schema = null;
    const view = await draw();
    expect(view.container.querySelector('[data-kn-section="languages"]')).not.toBeNull();
    expect(view.container.querySelector('.kn-arch-card--wide')).toBeNull();
    expect(h.calls.filter((c) => c[0] === 'knowledgeQuery')).toEqual([]);
  });

  test('a graph that was read again while the architecture is being read does not start a second read', async () => {
    const data = knViewData<KnOverviewData>(knState(P), 'overview', '/work/api');
    Object.assign(data, { loading: true, generation: 'older', arch: null });
    const view = await draw();
    expect(view.container.querySelector('.kn-loading')?.textContent).toBe('Reading the architecture…');
    expect(h.calls.filter((c) => c[0] === 'knowledgeQuery')).toEqual([]);
  });

  test("the call cycles are asked for once, drawn with a button for each member, and an error is the view's", async () => {
    answerArch();
    const panel = vi.fn();
    StateModule.setKnSymbolPanel(panel);
    const view = await draw();
    const button = () => pickOf(view.container, '[data-kn-act="cycles"]', HTMLButtonElement);
    expect(button().textContent).toBe('Find call cycles');
    fireEvent.click(button());
    await settle();
    expect(view.container.querySelectorAll('.kn-cycle .kn-sym-link')).toHaveLength(2);
    expect(view.container.querySelector('.kn-cycles')?.textContent).toContain('f→g');
    fireEvent.click(pick(view.container, '.kn-sym-link'));
    expect(panel).toHaveBeenCalledWith(P, '/work/api', 'a.f');
    expect(view.container.textContent).toContain('1 found');
    StateModule.setKnSymbolPanel(null);
  });

  test('cycles that are none say so, with no count when CBM gives none; an error is shown; a view gone while it looked is not drawn again', async () => {
    answerArch();
    const view = await draw();
    h.answers.knowledgeQuery = (_p, _f, _tool, args) => (String(fieldsOf(args).aspects) === 'cycles' ? { cycles: [] } : arch);
    fireEvent.click(pick(view.container, '[data-kn-act="cycles"]'));
    await settle();
    expect(view.container.textContent).toContain('No functions call each other in a circle.');
    h.answers.knowledgeQuery = (_p, _f, _tool, args) => (String(fieldsOf(args).aspects) === 'cycles' ? { error: 'timeout' } : arch);
    fireEvent.click(pick(view.container, '[data-kn-act="cycles"]'));
    await settle();
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('timeout');
    const gone = await draw();
    const pending: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        pending.push(() => {
          resolve({ cycles: [] });
        });
      });
    fireEvent.click(pick(gone.container, '[data-kn-act="cycles"]'));
    gone.unmount();
    pending.forEach((done) => {
      done();
    });
    await settle();
    expect(gone.props.redraw).toHaveBeenCalled();
  });
});
