// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Coverage view (coverage.tsx) in the cases its golden does not draw: what is listed of each gap
// and by folder, the folders left out by name, the repositories inside the folder, the other graphs inside it, a check of
// files and folders, and what happens when the reads end after the view has gone.
import { act, fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { KnowledgeCoverage, knCountText, knCoverageState } from './coverage';
import * as StateModule from './state';
import { knState, knViewData } from './state';
import type { KnStatus } from './state';
import { knowledgeHarness, project, ready, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const P = project();

const files = (paths: unknown[], extra: Record<string, unknown> = {}) => ({ files: paths, count: paths.length, ...extra });
/** What index_status answers, with a gap of each kind unless told otherwise. */
const gaps = (extra: Record<string, unknown> = {}) => ({
  parse_partial: files([{ path: 'a/b.ts', error_ranges: '10-12,30' }, { path: 'c.ts' }, 'd.ts']),
  parse_unusable: files([{ path: 'u.bin', reason: 'binary' }, { path: 'v.bin', error: 'unreadable' }, { path: 'w.bin' }]),
  skipped: files([{ path: 's.big', reason: 'too large' }]),
  not_indexed: { ...files([{ path: 'n/1', reason: 'ignored' }, { path: 'n/2', reason: 'ignored' }, { path: 'n/3' }]), files_count: 3, dirs: ['.claude', '.claude', 'x/.claude', '.'], dirs_count: 4 },
  coverage_note: 'Read the lists with care.',
  ...extra,
});
const folderStatus = (extra: Record<string, unknown> = {}): KnStatus => ({
  folders: [
    { ...ready('/work/api', 'api'), ...extra },
    { path: '/work/web', indexed: false },
  ],
});
const answer = (index: unknown, modules: unknown = { modules: [] }, other: Record<string, unknown> = {}) => {
  h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'index_status' ? index : (other[String(tool)] ?? {}));
  h.answers.knowledgeModules = () => modules;
};
const draw = async (status: KnStatus = folderStatus()) => {
  knState(P).status = status;
  const view = renderKnowledgeView(KnowledgeCoverage);
  await settle();
  return view;
};

describe('the counts', () => {
  test('the whole count, or how many are listed', () => {
    expect(knCountText(5, 5)).toBe('5');
    expect(knCountText(2000, 500)).toBe('500 of 2,000 listed');
    expect(knCoverageState(knState(P), '/work/api')).toMatchObject({ paths: '', gaps: null });
  });
});

describe('the gaps', () => {
  test('each list with its count, what it holds by folder, the lines, the reasons; Read in part opens the file at its first line', async () => {
    answer(gaps());
    const open = vi.spyOn(StateModule, 'knOpenInFiles').mockImplementation(() => Promise.resolve());
    const view = await draw();
    const card = (title: string) => pick(view.container, `[data-kn-gap-card="${title}"]`);
    expect(card('Read in part').querySelector('.ws-card-meta')?.textContent).toBe('3 files');
    expect(card('Read in part').textContent).toContain('lines 10-12,30');
    expect([...card('Read in part').querySelectorAll('.kn-chip .mono')].map((e) => e.textContent)).toEqual(['(top)', 'a/']);
    expect([...card('Could not read').querySelectorAll('.kn-label')].map((e) => e.textContent)).toEqual(['binary', 'unreadable']);
    expect(card('Skipped').querySelector('.ws-card-text')).toBeNull();
    expect(card('Skipped').querySelector('.ws-card-meta')?.textContent).toBe('1 file');
    fireEvent.click(pick(card('Read in part'), '[data-kn-i="0"]'));
    expect(open).toHaveBeenLastCalledWith(P, '/work/api', 'a/b.ts', 10);
    fireEvent.click(pick(card('Read in part'), '[data-kn-i="1"]'));
    expect(open).toHaveBeenLastCalledWith(P, '/work/api', 'c.ts', null);
    expect(view.container.querySelector('.kn-outline summary')?.textContent).toBe('How to read these lists');
    expect(view.container.querySelector('[data-kn-left-out] .kn-chips[title^="Why"]')?.textContent).toContain('ignored2');
    expect(view.container.querySelector('[data-kn-left-out] .kn-chips[title^="Why"]')?.textContent).toContain('other1');
  });

  test('the folders left out are counted by name, with the places a name is left out in; many places are cut short; one place reads in the singular', async () => {
    const dirs = [...Array.from({ length: 33 }, (_, i) => `d${i}/cache`), '.', 'solo/tmp'];
    answer(gaps({ not_indexed: { files: [], files_count: 0, dirs: [...dirs, '.'], dirs_count: dirs.length + 1 } }));
    const view = await draw();
    const chips = [...view.container.querySelectorAll<HTMLElement>('[data-kn-left-out] .kn-chip[title]')];
    expect(chips.length).toBeGreaterThan(0);
    const cache = chips.find((c) => c.textContent.startsWith('cache'));
    expect(cache?.title).toMatch(/^cache is left out in 33 places: .*, …$/);
    expect(chips.find((c) => c.textContent.startsWith('tmp'))?.title).toMatch(/^tmp is left out in 1 place: solo$/);
    expect(chips.find((c) => c.textContent.startsWith('(top)') || c.textContent.startsWith('.'))).toBeDefined();
  });

  test('no gap at all says every source file was read whole, with no note and no cut-short lists', async () => {
    answer({ parse_partial: { count: 0 }, parse_unusable: { count: 0 }, skipped: { count: 0 }, not_indexed: { files_count: 0, dirs_count: 0 } });
    const view = await draw();
    expect(view.container.querySelector('.kn-empty')?.textContent).toMatch(/^Every source file was read whole/);
    expect(view.container.querySelector('[data-kn-gap-card]')).toBeNull();
    expect(view.container.querySelector('.kn-outline summary')?.textContent).toBe('The folders');
    expect(view.container.querySelector('.kn-truncated')).toBeNull();
    expect(view.container.querySelector('[data-kn-left-out] .kn-chips[title^="Why"]')).toBeNull();
  });

  test('lists that CBM cut short are said to be cut; a list is shown with how many are listed; one gap reads in the singular', async () => {
    answer(gaps({ parse_partial: { ...files([{ path: 'a.ts' }]), count: 40, truncated: true }, skipped: files([{ path: 's' }]), not_indexed: { ...files([{ path: 'n' }]), files_count: 9, dirs: ['x'], dirs_count: 3 } }));
    const view = await draw();
    expect(view.container.querySelector('.kn-truncated')).not.toBeNull();
    expect(view.container.querySelector('[data-kn-gap-card="Read in part"] .ws-card-meta')?.textContent).toBe('1 of 40 listed files');
    expect(view.container.querySelector('[data-kn-left-out] .ws-card-meta')?.textContent).toContain('1 of 9 listed files');
  });

  test('a read that failed is the answer; a list that is drawn once is not read again; a graph read anew is read again', async () => {
    answer({ error: 'index busy' });
    const view = await draw();
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('index busy');
    const reads = () => h.calls.filter((c) => c[1][2] === 'index_status').length;
    expect(reads()).toBe(1);
    view.unmount();
    answer(gaps());
    knState(P).views.coverage = {};
    const first = await draw();
    expect(reads()).toBe(2);
    first.unmount();
    await draw();
    expect(reads()).toBe(2);
    const again = await draw(folderStatus({ index: { ...ready('/work/api', 'api').index, indexed_at: 'later' } }));
    expect(reads()).toBe(3);
    again.unmount();
  });

  test('a read that ends while one is already going, or after the view went, draws nothing more', async () => {
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(gaps());
        });
      });
    h.answers.knowledgeModules = () => ({ modules: [] });
    const view = await draw();
    expect(view.container.querySelector('.kn-loading')?.textContent).toBe('Reading the index…');
    view.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(view.container.querySelector('[data-kn-gap-card]')).toBeNull();
  });
});

describe('the repositories inside', () => {
  const modules = (list: unknown[], limited = false) => ({ modules: list, limited });
  const m = (extra: Record<string, unknown>) => ({ path: '/work/api/vendor/x', rel: 'vendor/x', kind: 'submodule', state: 'in', gaps: 0, attached: false, ...extra });

  test('each with its kind and where its code is; the one that is in no graph can be attached, once; the list that stopped early says so', async () => {
    answer(
      gaps(),
      modules(
        [m({ state: 'in', gaps: 1 }), m({ rel: 'b', state: 'in', gaps: 3, kind: 'clone' }), m({ rel: 'c', state: 'own', graph: 'g-c', kind: 'checkout' }), m({ rel: 'd', state: 'own' }), m({ rel: 'e', state: 'out' }), m({ rel: 'f', state: 'out', attached: true }), m({ rel: 'g', state: 'unknown', kind: 'odd' })],
        true,
      ),
    );
    const view = await draw();
    const text = [...view.container.querySelectorAll('.kn-module')].map((e) => [e.querySelector('.kn-label')?.textContent, e.querySelector('.kn-result-meta')?.textContent]);
    expect(text).toEqual([
      ['submodule', 'in this graph · 1 gap flagged'],
      ['repository', 'in this graph · 3 gaps flagged'],
      ['checkout of another repository', 'a graph of its own · g-c'],
      ['submodule', 'a graph of its own'],
      ['submodule', "in no graph: this folder's rules leave it out"],
      ['submodule', "in no graph: this folder's rules leave it out"],
      ['repository', 'this folder has no graph yet'],
    ]);
    expect(view.container.querySelector('[data-kn-modules] .ws-card-meta')?.textContent).toBe('7+');
    expect(view.container.querySelectorAll('[data-kn-module-attach]')).toHaveLength(1);
    expect(view.container.textContent).toContain('The search stopped early');
  });

  test('Attach attaches the folder, reads the status, draws again; an error is told and the button stays free', async () => {
    answer(gaps(), modules([m({ state: 'out' })]));
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text: unknown) => {
      alerts.push(String(text));
    });
    const view = await draw();
    const attach = () => pickOf(view.container, '[data-kn-module-attach]', HTMLButtonElement);
    h.answers.attachProjectFolder = () => ({ error: 'not a folder' });
    await act(async () => {
      attach().click();
      await Promise.resolve();
    });
    await settle();
    expect(alerts).toEqual(['not a folder']);
    expect(attach().disabled).toBe(false);
    h.answers.attachProjectFolder = () => ({});
    answer(gaps(), modules([]));
    await act(async () => {
      attach().click();
      await Promise.resolve();
    });
    await settle();
    expect(h.calls.find((c) => c[0] === 'attachProjectFolder')?.[1]).toEqual(['p1', { path: '/work/api/vendor/x', mode: 'in-place' }]);
    expect(h.calls.some((c) => c[0] === 'getKnowledgeStatus')).toBe(true);
    expect(view.container.querySelector('[data-kn-module-attach]')).toBeNull();
  });

  test('an error is shown in its own card; no repository, and no search that stopped, is no card; one that is being looked for says so; without the call it is not asked', async () => {
    answer(gaps(), { error: 'no modules' });
    const failed = await draw();
    expect(failed.container.querySelector('.ws-card .kn-notice-error')?.textContent).toBe('no modules');
    failed.unmount();
    knState(P).views.coverage = {};
    answer(gaps(), modules([]));
    const none = await draw();
    expect(none.container.querySelector('[data-kn-modules]')).toBeNull();
    none.unmount();
    knState(P).views.coverage = {};
    h.answers.knowledgeModules = () => new Promise(() => undefined);
    answer(gaps());
    h.answers.knowledgeModules = () => new Promise(() => undefined);
    const looking = await draw();
    expect(looking.container.querySelector('.kn-loading')?.textContent).toBe('Looking for repositories inside…');
    looking.unmount();
    knState(P).views.coverage = {};
    const real = window.api;
    Object.assign(window, { api: { platform: 'linux', knowledgeQuery: () => Promise.resolve(gaps()) } });
    const without = await draw();
    expect(without.container.querySelector('[data-kn-modules]')).toBeNull();
    Object.assign(window, { api: real });
  });

  test('a repository search that is answered after the view went draws nothing; one already going is not started again', async () => {
    answer(gaps());
    const waiting: (() => void)[] = [];
    h.answers.knowledgeModules = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(modules([m({})]));
        });
      });
    const view = await draw();
    view.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(view.container.querySelector('[data-kn-modules]')).toBeNull();
    expect(h.calls.filter((c) => c[0] === 'knowledgeModules')).toHaveLength(1);
  });
});

describe('a click on what was drawn before the data changed', () => {
  test('Attach on a repository that is gone from the list does nothing; one answered after the view went draws nothing', async () => {
    answer(gaps(), { modules: [{ path: '/work/api/v/x', rel: 'v/x', kind: 'clone', state: 'out', gaps: 0, attached: false }] });
    const view = await draw();
    const attach = pickOf(view.container, '[data-kn-module-attach]', HTMLButtonElement);
    knViewData<{ modules: unknown }>(knState(P), 'coverage', '/work/api').modules = null;
    fireEvent.click(attach);
    expect(h.calls.some((c) => c[0] === 'attachProjectFolder')).toBe(false);
    expect(attach.disabled).toBe(false);
    knViewData<{ modules: unknown }>(knState(P), 'coverage', '/work/api').modules = { modules: [{ path: '/work/api/v/x', rel: 'v/x', kind: 'clone', state: 'out', gaps: 0, graph: null, attached: false }], limited: false };
    const waiting: (() => void)[] = [];
    h.answers.attachProjectFolder = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve({});
        });
      });
    fireEvent.click(attach);
    view.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(h.calls.some((c) => c[0] === 'attachProjectFolder')).toBe(true);
  });

  test('a graph deleted after the view went away draws nothing; a status with no index date reads the gaps for the empty generation', async () => {
    answer(gaps());
    const view = await draw(folderStatus({ inner: [{ rel: 'sub', name: 'n' }] }));
    const waiting: (() => void)[] = [];
    h.answers.knowledgeDeleteInnerGraph = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve({});
        });
      });
    fireEvent.click(pick(view.container, '[data-kn-inner-delete="0"]'));
    view.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(h.calls.some((c) => c[0] === 'knowledgeDeleteInnerGraph')).toBe(true);
    knState(P).views.coverage = {};
    const bare = await draw({ folders: [] });
    expect(knViewData(knState(P), 'coverage', '/work/api')).toMatchObject({ generation: '' });
    expect(bare.container.querySelector('[data-kn-gap-card]')).not.toBeNull();
  });
});

describe('the other graphs inside the folder', () => {
  test('are listed; Delete asks, reads the status again, and draws; an error is told', async () => {
    answer(gaps());
    const alerts: string[] = [];
    vi.spyOn(window, 'alert').mockImplementation((text: unknown) => {
      alerts.push(String(text));
    });
    const view = await draw(folderStatus({ inner: [{ rel: 'sub', name: 'work-api-sub' }] }));
    expect(view.container.querySelector('[data-kn-inner] .ws-card-meta')?.textContent).toBe('1');
    const del = () => pickOf(view.container, '[data-kn-inner-delete="0"]', HTMLButtonElement);
    h.answers.knowledgeDeleteInnerGraph = () => ({ error: 'locked' });
    await act(async () => {
      del().click();
      await Promise.resolve();
    });
    await settle();
    expect(alerts).toEqual(['locked']);
    expect(del().disabled).toBe(false);
    h.answers.knowledgeDeleteInnerGraph = () => ({});
    await act(async () => {
      del().click();
      await Promise.resolve();
    });
    await settle();
    expect(h.calls.filter((c) => c[0] === 'knowledgeDeleteInnerGraph').at(-1)?.[1]).toEqual(['p1', '/work/api', 'work-api-sub']);
    expect(h.calls.some((c) => c[0] === 'getKnowledgeStatus')).toBe(true);
    expect((await draw()).container.querySelector('[data-kn-inner]')).toBeNull();
  });
});

describe('the check of files and folders', () => {
  const check = async (view: { container: HTMLElement }, text: string) => {
    fireEvent.change(pick(view.container, '[data-kn-field="paths"]'), { target: { value: text } });
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
  };
  const asked = () => h.calls.filter((c) => c[1][2] === 'check_index_coverage').map((c) => c[1][3]);

  test('files and folders (ending in a slash) are asked apart, at most 128 and 32; nothing typed asks nothing', async () => {
    answer(gaps(), { modules: [] }, { check_index_coverage: { paths: [] } });
    const view = await draw();
    await check(view, ' , , ');
    expect(asked()).toEqual([]);
    await check(view, 'src/a.ts, src/, src\\win\\, //');
    expect(asked()[0]).toEqual({ paths: ['src/a.ts'], scopes: ['src', 'src\\win'] });
    await check(view, 'only/');
    expect(asked()[1]).toEqual({ scopes: ['only'] });
    await check(view, 'only.ts');
    expect(asked()[2]).toEqual({ paths: ['only.ts'] });
    const many = Array.from({ length: 150 }, (_, i) => `f${i}`)
      .concat(Array.from({ length: 40 }, (_, i) => `d${i}/`))
      .join(',');
    await check(view, many);
    expect(asked()[3]).toHaveProperty('paths.length', 128);
    expect(asked()[3]).toHaveProperty('scopes.length', 32);
  });

  test('the answer as a table: each path with its status and what to do, each folder with its gaps; an error is the answer', async () => {
    answer(
      gaps(),
      { modules: [] },
      {
        check_index_coverage: {
          paths: [{ path: 'a.ts', status: 'indexed', freshness: 'fresh', recommended_action: 'do_nothing_now' }, { requested_path: 'b.ts' }],
          scopes: [{ scope: 'src', status: 'partial', total: 3 }, { requested_scope: 'lib', status: 'clean', total: 1 }, {}],
        },
      },
    );
    const view = await draw();
    await check(view, 'a.ts, src/');
    const rows = [...view.container.querySelectorAll('.kn-table tbody tr')].map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent));
    expect(rows).toEqual([
      ['a.ts', 'indexed', 'fresh', 'do nothing now'],
      ['b.ts', '', '', ''],
      ['src/', 'partial', '', '3 gaps'],
      ['lib/', 'clean', '', '1 gap'],
      ['/', '', '', '0 gaps'],
    ]);
    expect(view.container.querySelector<HTMLInputElement>('[data-kn-field="paths"]')?.value).toBe('a.ts, src/');
    h.answers.knowledgeQuery = (_p, _f, tool) => (tool === 'check_index_coverage' ? { error: 'bad path' } : gaps());
    await check(view, 'x');
    expect(view.container.querySelector('.kn-notice-error')?.textContent).toBe('bad path');
  });

  test('a form that lost its field asks nothing; an answer after the view went draws nothing', async () => {
    answer(gaps(), { modules: [] }, { check_index_coverage: { paths: [] } });
    const view = await draw();
    view.container.querySelector('[data-kn-field="paths"]')?.remove();
    fireEvent.submit(pick(view.container, 'form'));
    await settle();
    expect(asked()).toEqual([]);
    const second = await draw();
    const waiting: (() => void)[] = [];
    h.answers.knowledgeQuery = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve({ paths: [] });
        });
      });
    fireEvent.change(pick(second.container, '[data-kn-field="paths"]'), { target: { value: 'z.ts' } });
    fireEvent.submit(pick(second.container, 'form'));
    second.container.remove();
    waiting.forEach((done) => {
      done();
    });
    await settle();
    expect(second.container.querySelector('.kn-table')).toBeNull();
  });
});
