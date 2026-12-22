// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from 'vitest';
import { plainProject, projectForTab, projectOnScreen, tabOfView, viewsTab } from './vcs-scope';
import { gitStagesLines } from '../git-changes/changes-model';

const project = { id: 'p1', name: 'one' };
const scoped = { id: 'hg:p1', name: 'one' };

describe('the project as each tab takes it', () => {
  it('scopes the id on the Mercurial tab only', () => {
    expect(projectForTab(project, 'hg')).toEqual(scoped);
    expect(projectForTab(project, 'git')).toBe(project);
    expect(projectForTab<{ id?: string }>({}, 'hg')).toEqual({});
    expect(plainProject(scoped)).toEqual(project);
    expect(plainProject(project)).toBe(project);
    expect(projectOnScreen(project, () => 'hg')).toEqual(scoped);
    expect(projectOnScreen(null, () => 'hg')).toBeNull();
  });

  it('a view sees its own tab as git, the other of the two as neither', () => {
    expect(viewsTab(project, () => 'git')).toBe('git');
    expect(viewsTab(project, () => 'hg')).toBe('other');
    expect(viewsTab(scoped, (p) => (p.id === 'p1' ? 'hg' : 'wrong'))).toBe('git');
    expect(viewsTab(scoped, () => 'git')).toBe('other');
    expect(viewsTab(scoped, () => 'plan')).toBe('plan');
  });

  it('a view that asks for the git tab gets its own', () => {
    expect(tabOfView(scoped, 'git')).toBe('hg');
    expect(tabOfView(project, 'git')).toBe('git');
    expect(tabOfView(scoped, 'plan')).toBe('plan');
  });
});

it('the page says which of the two is on screen', () => {
  projectOnScreen(project, () => 'hg');
  expect(document.documentElement.dataset['vcs']).toBe('hg');
  expect(gitStagesLines('hg:p1')).toBe(false);
  projectOnScreen(project, () => 'git');
  expect(document.documentElement.dataset['vcs']).toBe('git');
  expect(gitStagesLines('p1')).toBe(true);
});
