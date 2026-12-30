// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's state (state.ts), part 1: the folders it offers, the names it gives them, its signatures, the
// status it loads, and its drawing through knTabHooks.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  KN_VIEW_IDS,
  knAttachedFolders,
  knFolder,
  knFolderLabel,
  knFolderStatus,
  knFolders,
  knGateSignature,
  knImpactState,
  knLensState,
  knLoadStatus,
  knNumber,
  knProjectTitle,
  knRedraw,
  knRelPath,
  knSearchState,
  knState,
  knStatusChanged,
  knStatusSignature,
  knTabHooks,
  knViewData,
  knVisible,
  knWorktreeTitle,
} from './state';
import type { KnProject } from './state';
import { newBody, project, ready, status, knowledgeHarness } from './knowledge.scenarios';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();
const p = (folders?: string[]): KnProject => project(folders);

describe('the folders', () => {
  test("the status's folders come first, a worktree with the fields of the project's own row; before it, the project folder and the attached ones", () => {
    const proj: KnProject = {
      id: 'p1',
      root: '/r',
      folders: [
        { path: '/r', mode: 'project' },
        { path: '/r/wt', mode: 'worktree', branch: 'dev' },
        { path: '/r/api', mode: 'in-place' },
      ],
    };
    expect(knFolders(proj).map((f) => [f.path, f.mode])).toEqual([
      ['/r', 'project'],
      ['/r/wt', 'worktree'],
      ['/r/api', 'in-place'],
    ]);
    knState(proj).status = { folders: [{ path: '/r', mode: 'project' }, { path: '/r/wt', sourcePath: '/src' }, { path: '/gone' }, { path: '' }, { path: '/r/api', mode: 'worktree' }] };
    const listed = knFolders(proj);
    expect(listed.map((f) => f.path)).toEqual(['/r', '/r/wt', '/gone', '/r/api']);
    expect(listed[1]).toMatchObject({ path: '/r/wt', mode: 'worktree', branch: 'dev', sourcePath: '/src' });
    expect(listed[3]?.mode).toBe('worktree');
    expect(listed[0]).toEqual({ path: '/r', mode: 'project' });
  });

  test('a project without folders or without a root', () => {
    expect(knFolders({ id: 'x', root: '/r', folders: null })).toEqual([{ path: '/r', mode: 'project' }]);
    expect(knFolders({ id: 'x2', folders: [{ path: '/a' }, { path: '' }] })).toEqual([{ path: '/a' }]);
    knState(p()).status = { folders: [] };
    expect(knFolders(p()).map((f) => f.path)).toEqual(['/work/proj', '/work/api', '/work/web']);
    expect(knAttachedFolders(p()).map((f) => f.path)).toEqual(['/work/api', '/work/web']);
  });

  test("a folder's label says what the project folder is, else the folder's name", () => {
    expect(knFolderLabel({ path: '/a/b/proj', mode: 'project' })).toBe('Project folder');
    expect(knFolderLabel({ path: '/a/b/api', mode: 'in-place' })).toBe('api');
    expect(knFolderLabel(null)).toBe('');
    expect(knFolderLabel({ path: '' })).toBe('');
  });

  test("what a worktree is a checkout of, and the project folder's title", () => {
    expect(knWorktreeTitle(null)).toBe('');
    expect(knWorktreeTitle({ path: '/a', mode: 'in-place' })).toBe('');
    expect(knWorktreeTitle({ path: '/a', mode: 'worktree' })).toMatch(/^Worktree\. Its code graph is its own/);
    expect(knWorktreeTitle({ path: '/a', mode: 'worktree', sourcePath: '/src', branch: 'dev' })).toMatch(/^Worktree of \/src, branch dev\. /);
    expect(knProjectTitle({ path: '/a/b' })).toMatch(/^\/a\/b: the project's own folder/);
  });

  test("the folder shown: the one picked, else the first attached one with a graph, the project's, an attached one, the project folder, none", () => {
    const proj = p();
    const s = knState(proj);
    expect(knFolder(proj)).toBe('/work/api');
    s.status = status();
    expect(knFolder(proj, s)).toBe('/work/api');
    s.folder = '/work/web';
    expect(knFolder(proj, s)).toBe('/work/web');
    s.folder = '/not/offered';
    expect(knFolder(proj, s)).toBe('/work/api');
    s.status = {
      folders: [
        { path: '/work/proj', mode: 'project', indexed: true },
        { path: '/work/api', mode: 'in-place' },
      ],
    };
    expect(knFolder(proj, s)).toBe('/work/proj');
    s.status = {
      folders: [
        { path: '/work/proj', mode: 'project' },
        { path: '/work/api', mode: 'in-place' },
      ],
    };
    expect(knFolder(proj, s)).toBe('/work/api');
    s.status = { folders: [{ path: '/work/proj', mode: 'project' }] };
    expect(knFolder(proj, s)).toBe('/work/proj');
    expect(knFolder({ id: 'none', folders: [] })).toBeNull();
    expect(knFolderStatus(s, '/work/proj')?.mode).toBe('project');
    expect(knFolderStatus(s, '/nope')).toBeNull();
    expect(knFolderStatus({ ...s, status: null }, '/work/proj')).toBeNull();
  });

  test("each view's data of a folder is made once, with its start values", () => {
    const s = knState(p());
    const data = knViewData<{ n?: number }>(s, 'x', '/f');
    data.n = 1;
    expect(knViewData(s, 'x', '/f')).toBe(data);
    expect(knViewData(s, 'x', '/g')).not.toBe(data);
    expect(knSearchState(s, '/f')).toMatchObject({ kind: 'symbols', query: '', results: null });
    expect(knImpactState(s, '/f')).toMatchObject({ against: 'uncommitted', depth: 2 });
    expect(knLensState(s, '/f')).toMatchObject({ workspace: 'galaxy', info: null });
    expect(knSearchState(s, '/f')).toBe(knSearchState(s, '/f'));
    expect(KN_VIEW_IDS).toContain('overview');
  });
});

describe('names and signatures', () => {
  test('a file as the Files tab names it, relative to the folder', () => {
    expect(knRelPath('/r', '')).toBeNull();
    expect(knRelPath('/r', null)).toBeNull();
    expect(knRelPath('/r/', '/r/a/b.ts')).toBe('a/b.ts');
    expect(knRelPath('/r', '/r')).toBe('');
    expect(knRelPath('C:\\r', 'C:\\r\\a.ts')).toBe('a.ts');
    expect(knRelPath('/r', 'rel/x.ts')).toBe('rel/x.ts');
    expect(knRelPath('/r', '/other/x.ts')).toBeNull();
    expect(knRelPath(null, '/abs.ts')).toBeNull();
    expect(knRelPath(undefined, 'rel.ts')).toBe('rel.ts');
  });

  test('numbers with thousands, and zero for anything else', () => {
    expect(knNumber(1234567)).toBe('1,234,567');
    expect(knNumber(undefined)).toBe('0');
    expect(knNumber('12')).toBe('12');
  });

  test('the signature of a status changes with what the tab shows, and is empty without one', () => {
    expect(knStatusSignature(null)).toBe('');
    expect(knStatusSignature(undefined)).toBe('');
    const a = knStatusSignature(status());
    expect(knStatusSignature(status())).toBe(a);
    const moved = status();
    moved.folders = [{ ...ready('/work/api', 'api', 99) }];
    expect(knStatusSignature(moved)).not.toBe(a);
    expect(knStatusSignature({})).toBe(knStatusSignature({ folders: [] }));
    expect(knStatusSignature({ error: 'x' })).not.toBe(knStatusSignature({}));
  });

  test('the gate signature follows the binary, the folders, the folder shown and its index job', () => {
    const proj = p();
    const s = knState(proj);
    const none = knGateSignature(proj, s);
    s.status = status();
    const ok = knGateSignature(proj, s);
    expect(ok).not.toBe(none);
    s.status = { ...status(), folders: [{ path: '/work/api', indexed: false, job: { state: 'failed' } }] };
    expect(knGateSignature(proj, s)).not.toBe(ok);
    const running = { state: 'running', phase: 'parsing' };
    s.status = { ...status(), folders: [{ path: '/work/api', indexed: false, job: running }] };
    expect((JSON.parse(knGateSignature(proj, s)) as boolean[]).slice(-2)).toEqual([true, false]);
  });
});

describe('the status', () => {
  test('is loaded once, the same status is no change, a new one is, and a second request that overtakes the first wins', async () => {
    const proj = p();
    expect(await knLoadStatus(proj)).toBe(true);
    expect(knState(proj).status?.folders).toHaveLength(2);
    expect(knState(proj).loading).toBe(false);
    expect(await knLoadStatus(proj)).toBe(false);
    const slow: ((value: unknown) => void)[] = [];
    h.answers.getKnowledgeStatus = () =>
      new Promise((resolve) => {
        slow.push(resolve);
      });
    const first = knLoadStatus(proj);
    const second = knLoadStatus(proj);
    slow[1]?.({ ...status(), error: undefined, settings: { enabled: false } });
    slow[0]?.(status());
    expect(await second).toBe(true);
    expect(await first).toBe(false);
    expect(knState(proj).status?.settings?.enabled).toBe(false);
  });

  test("an error answer is kept as the tab's error: a change only when it is a new one; the next good answer clears it", async () => {
    const proj = p();
    h.answers.getKnowledgeStatus = () => ({ error: 'boom' });
    expect(await knLoadStatus(proj)).toBe(true);
    expect(await knLoadStatus(proj)).toBe(false);
    expect(knState(proj).error).toBe('boom');
    h.answers.getKnowledgeStatus = () => status();
    expect(await knLoadStatus(proj)).toBe(true);
    expect(knState(proj).error).toBeNull();
  });

  test("knVisible: the tab's body is in the page, its project is selected and the tab is the knowledge one", () => {
    const proj = p();
    const body = newBody(h);
    expect(knVisible(proj, body)).toBe(true);
    expect(knVisible(proj, null)).toBe(false);
    expect(knVisible(proj, document.createElement('div'))).toBe(false);
    h.page.tab = 'files';
    expect(knVisible(proj, body)).toBe(false);
    h.page.tab = 'knowledge';
    h.page.selected = null;
    expect(knVisible(proj, body)).toBe(false);
  });
});

describe("drawing is the tab's hooks", () => {
  const real = { render: knTabHooks.render, refreshBar: knTabHooks.refreshBar };
  const draws: string[] = [];
  beforeEach(() => {
    draws.length = 0;
    knTabHooks.render = (proj) => {
      draws.push(`render:${proj.id}`);
    };
    knTabHooks.refreshBar = (proj) => {
      draws.push(`bar:${proj.id}`);
    };
  });
  afterEach(() => {
    Object.assign(knTabHooks, real);
  });

  test('knRedraw draws the tab that is on screen only', () => {
    const proj = p();
    knRedraw(proj);
    const body = newBody(h);
    body.className = 'ws-body kn-body';
    knRedraw(proj);
    h.page.tab = 'files';
    knRedraw(proj);
    expect(draws).toEqual(['render:p1']);
  });

  test('a status change draws the whole tab for the Overview, the Settings, a changed gate or a missing bar, else only the bar', () => {
    const proj = p();
    const s = knState(proj);
    const body = newBody(h);
    body.className = 'ws-body kn-body';
    knStatusChanged(proj);
    expect(draws).toEqual(['render:p1']);
    const bar = document.createElement('div');
    bar.className = 'kn-subnav';
    body.appendChild(bar);
    s.view = 'search';
    s.gateSig = knGateSignature(proj, s);
    knStatusChanged(proj);
    expect(draws.at(-1)).toBe('bar:p1');
    s.gateSig = 'other';
    knStatusChanged(proj);
    expect(draws.at(-1)).toBe('render:p1');
    s.view = 'settings';
    s.gateSig = knGateSignature(proj, s);
    knStatusChanged(proj);
    expect(draws.at(-1)).toBe('render:p1');
    s.view = 'overview';
    knStatusChanged(proj);
    expect(draws.at(-1)).toBe('render:p1');
    h.page.tab = 'files';
    const before = draws.length;
    knStatusChanged(proj);
    expect(draws).toHaveLength(before);
    h.viewer.replaceChildren();
    h.page.tab = 'knowledge';
    knStatusChanged(proj);
    expect(draws).toHaveLength(before);
  });
});

describe("the hooks before the tab's view sets its own", () => {
  test('draw nothing', async () => {
    vi.resetModules();
    const fresh = await import('./state');
    expect(() => {
      fresh.renderKnowledgeTab(p(), document.createElement('div'));
    }).not.toThrow();
    expect(() => {
      fresh.knTabHooks.refreshBar(p(), document.createElement('div'));
    }).not.toThrow();
  });
});
