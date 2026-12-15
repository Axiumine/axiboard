// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab reached from the rest of the project page (links.tsx) in the cases its test does not draw:
// the Impact button, the menus of a commit, the Code graph card for a status without the folders, with an error, with
// its cache, with its element gone, and its search box.
import { act, fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import {
  KN_SIDE_TTL_MS, knGitMenuItems, knImpactButtonHtml, knIsAttached, knOpenFileSymbols, knOpenImpact, knOpenSearch, knProjectById, knRenderSideCard,
  knSideCache,
} from './links';
import type { KnMenuItem } from './links';
import { knImpactState, knSearchState, knState, knTabHooks } from './state';
import { knowledgeHarness, project, ready } from './knowledge.scenarios';

const h = knowledgeHarness();
const P = project();

describe('the entries', () => {
  test('the Impact button is markup with its action', () => {
    expect(knImpactButtonHtml()).toContain('data-kn-act="git-impact"');
  });

  test('a folder is attached when the project lists it; a project may be missing', () => {
    expect(knIsAttached(P, '/work/api')).toBe(true);
    expect(knIsAttached(P, '/other')).toBe(false);
    expect(knIsAttached(P, '')).toBe(false);
    expect(knIsAttached(null, '/work/api')).toBe(false);
    expect(knIsAttached({ id: 'x', folders: null }, '/work/api')).toBe(false);
    expect(knProjectById('p1')).toBe(P === h.page.selected ? P : h.page.selected);
    expect(knProjectById('nope')).toBeNull();
  });

  test('the Impact view of a folder starts on its own; for a folder that is not attached nothing happens', () => {
    h.page.tab = 'files';
    knOpenImpact(P, '/not/attached', 'branch', 'dev');
    expect(h.calls).toEqual([]);
    knOpenImpact(P, '/work/web', 'since', 'v1');
    expect(knImpactState(knState(P), '/work/web')).toMatchObject({ against: 'since', ref: 'v1', scope: 'impact', autorun: true });
    knOpenImpact(P, '/work/web');
    expect(knImpactState(knState(P), '/work/web')).toMatchObject({ against: 'uncommitted', ref: '' });
    expect(h.page.tab).toBe('knowledge');
  });

  test('on the knowledge tab already, the tab is drawn again instead of shown', () => {
    const render = vi.spyOn(knTabHooks, 'render').mockImplementation(() => undefined);
    const body = document.createElement('div');
    body.id = 'ws-body';
    body.className = 'ws-body kn-body';
    h.viewer.appendChild(body);
    knOpenImpact(P, '/work/web');
    knOpenFileSymbols(P, '/work/web', 'src/a.ts');
    expect(render).toHaveBeenCalledTimes(2);
    expect(knSearchState(knState(P), '/work/web')).toMatchObject({ filePattern: 'src/a.ts', autorun: true, kind: 'symbols' });
  });

  test('the symbols of a file need an attached folder and a file; a search from the card with nothing typed does not run', () => {
    knOpenFileSymbols(P, '/not/attached', 'a.ts');
    knOpenFileSymbols(P, '/work/web', '');
    expect(h.calls).toEqual([]);
    knOpenSearch(P, '/work/web', '   ');
    expect(knSearchState(knState(P), '/work/web')).toMatchObject({ query: '   ', autorun: false });
    knOpenSearch(P, '/work/web', 'handler');
    expect(knSearchState(knState(P), '/work/web')).toMatchObject({ query: 'handler', autorun: true });
  });

  test('the History\'s menus: the impact of the uncommitted changes, or since a commit; none for anything else', () => {
    const [uncommitted] = knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'uncommitted') as [KnMenuItem];
    expect(uncommitted.label).toBe('Impact of the uncommitted changes');
    uncommitted.onClick();
    expect(knImpactState(knState(P), '/work/api')).toMatchObject({ against: 'uncommitted' });
    const [commit] = knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', { hash: 'abc' }) as [KnMenuItem];
    commit.onClick();
    expect(knImpactState(knState(P), '/work/api')).toMatchObject({ against: 'since', ref: 'abc' });
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', {})).toEqual([]);
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', null)).toEqual([]);
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'branch')).toEqual([]);
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/other' }, 'uncommitted')).toEqual([]);
    expect(knGitMenuItems({ projectId: 'nope', folderPath: '/work/api' }, 'uncommitted')).toEqual([]);
  });
});

describe('the Code graph card', () => {
  const card = (): HTMLElement => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return el;
  };
  const on = () => { h.answers.getKnowledgeSettings = () => ({ settings: { enabled: true } }); };
  const render = (el: HTMLElement | null | undefined) => act(async () => { await knRenderSideCard(P, el); });

  test('nothing without an element or without the call', async () => {
    await render(null);
    await render(undefined);
    const el = card();
    const real = window.api;
    (window as unknown as { api: unknown }).api = {};
    await render(el);
    (window as unknown as { api: unknown }).api = real;
    expect(el.hidden).toBe(false);
    expect(el.innerHTML).toBe('');
  });

  test('a graph that is off hides the card, even one that was drawn; a card that answers nothing is off too', async () => {
    on();
    knSideCache.clear();
    h.answers.getKnowledgeStatus = () => ({ folders: [] });
    const el = card();
    await render(el);
    expect(el.hidden).toBe(false);
    h.answers.getKnowledgeSettings = () => null;
    await render(el);
    expect(el.hidden).toBe(true);
    expect(el.innerHTML).toBe('');
    const never = card();
    await render(never);
    expect(never.hidden).toBe(true);
  });

  test('no folders, then folders with their job, their index and their state; the status is read once in the time to live', async () => {
    on();
    knSideCache.clear();
    h.answers.getKnowledgeStatus = () => ({ folders: [] });
    const el = card();
    await render(el);
    expect(el.textContent).toContain('No folders attached.');
    await render(el);
    expect(h.calls.filter(c => c[0] === 'getKnowledgeStatus')).toHaveLength(1);
    knSideCache.set('p1', { at: Date.now() - KN_SIDE_TTL_MS - 1, status: null });
    h.answers.getKnowledgeStatus = () => ({ folders: [
      ready('/work/api', 'api', 1200),
      { path: '/work/web', indexed: false, job: { state: 'running', kind: 'index' } },
      { path: '/work/cli', indexed: false },
      { path: '/work/old', indexed: true },
    ] });
    await render(el);
    expect(h.calls.filter(c => c[0] === 'getKnowledgeStatus')).toHaveLength(2);
    expect([...el.querySelectorAll('.ws-frow-detail')].map(e => e.textContent)).toEqual([expect.stringMatching(/^1,200 nodes · /), 'Indexing…', 'not indexed', 'not indexed']);
  });

  test('a status that is an error is not available; the card says so and has no search box', async () => {
    on();
    knSideCache.clear();
    h.answers.getKnowledgeStatus = () => ({ error: 'no binary' });
    const el = card();
    await render(el);
    expect(el.textContent).toContain('codebase-memory-mcp is not available.');
    expect(el.querySelector('form')).toBeNull();
  });

  test('an element that went away while the card was read is left alone', async () => {
    on();
    knSideCache.clear();
    h.answers.getKnowledgeStatus = () => ({ folders: [] });
    const el = document.createElement('div');
    await render(el);
    expect(el.innerHTML).toBe('');
  });

  test('Open shows the tab; a search from the box opens the Search view of the folder shown, and one with no folder does nothing', async () => {
    on();
    knSideCache.clear();
    h.answers.getKnowledgeStatus = () => ({ folders: [ready('/work/api', 'api')] });
    h.page.tab = 'files';
    const el = card();
    await render(el);
    fireEvent.click(el.querySelector('[data-kn-act="open"]') as HTMLElement);
    expect(h.page.tab).toBe('knowledge');
    const input = el.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'handler' } });
    fireEvent.submit(el.querySelector('form') as HTMLElement);
    expect(knState(P).view).toBe('search');
    expect(knSearchState(knState(P), '/work/api').query).toBe('handler');
    el.querySelector('input')?.remove();
    fireEvent.submit(el.querySelector('form') as HTMLElement);
    expect(knSearchState(knState(P), '/work/api').query).toBe('');
    const empty = { id: 'p9', root: '', folders: [] };
    knSideCache.set('p9', { at: Date.now(), status: { folders: [] } });
    const lone = card();
    await act(async () => { await knRenderSideCard(empty, lone); });
    fireEvent.submit(lone.querySelector('form') as HTMLElement);
    expect(knState(empty).view).toBe('overview');
  });
});
