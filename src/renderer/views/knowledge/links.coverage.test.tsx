// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab reached from the rest of the project page (links.tsx) in the cases its test does not draw:
// the Impact button, a folder that is not attached, the tab already on screen and the menus of a commit.
import { describe, expect, test, vi } from 'vitest';
import { knGitMenuItems, knImpactButtonHtml, knIsAttached, knOpenFileSymbols, knOpenImpact, knProjectById } from './links';
import { knImpactState, knSearchState, knState, knTabHooks } from './state';
import { at, knowledgeHarness, project } from './knowledge.scenarios';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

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

  test('the symbols of a file need an attached folder and a file', () => {
    knOpenFileSymbols(P, '/not/attached', 'a.ts');
    knOpenFileSymbols(P, '/work/web', '');
    expect(h.calls).toEqual([]);
  });

  test("the History's menus: the impact of the uncommitted changes, or since a commit; none for anything else", () => {
    const uncommitted = at(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'uncommitted'), 0);
    expect(uncommitted.label).toBe('Impact of the uncommitted changes');
    uncommitted.onClick();
    expect(knImpactState(knState(P), '/work/api')).toMatchObject({ against: 'uncommitted' });
    const commit = at(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', { hash: 'abc' }), 0);
    commit.onClick();
    expect(knImpactState(knState(P), '/work/api')).toMatchObject({ against: 'since', ref: 'abc' });
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', {})).toEqual([]);
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'commit', null)).toEqual([]);
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/work/api' }, 'branch')).toEqual([]);
    expect(knGitMenuItems({ projectId: 'p1', folderPath: '/other' }, 'uncommitted')).toEqual([]);
    expect(knGitMenuItems({ projectId: 'nope', folderPath: '/work/api' }, 'uncommitted')).toEqual([]);
  });
});
