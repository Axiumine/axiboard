// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's data: a state for each project, the remote a folder was given, and the views' names.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { GITLAB_LABELS, GITLAB_VIEWS, gitlabTabState, isGitlabView, resetGitlabTabStates, saveRemote, savedRemote } from './model';

beforeEach(() => { localStorage.clear(); resetGitlabTabStates(); });
afterEach(() => { localStorage.clear(); resetGitlabTabStates(); });

test('a project keeps one state while the app runs, and a reset forgets it', () => {
  const state = gitlabTabState('p1');
  expect(state).toEqual({ view: 'mrs', repositories: null, selectedRepo: null, repos: new Map() });
  state.view = 'issues';
  expect(gitlabTabState('p1')).toBe(state);
  expect(gitlabTabState('p2')).not.toBe(state);
  resetGitlabTabStates();
  expect(gitlabTabState('p1').view).toBe('mrs');
});

test('the remote a folder was given is kept for the project, folder by folder', () => {
  expect(savedRemote('p1', '/a')).toBeNull();
  saveRemote('p1', '/a', 'upstream');
  saveRemote('p1', '/b', 'origin');
  expect(savedRemote('p1', '/a')).toBe('upstream');
  expect(savedRemote('p1', '/b')).toBe('origin');
  expect(savedRemote('p2', '/a')).toBeNull();
});

test('a store that cannot be read or written leaves no remote and no error', () => {
  localStorage.setItem('axiboard.gitlab.remotes.p1', '{not json');
  expect(savedRemote('p1', '/a')).toBeNull();
  expect(() => saveRemote('p1', '/a', 'origin')).not.toThrow();
  localStorage.setItem('axiboard.gitlab.remotes.p1', JSON.stringify({ '/a': 5 }));
  expect(savedRemote('p1', '/a')).toBeNull();
});

test('the views are merge requests, issues and pipelines, each with its words', () => {
  expect([...GITLAB_VIEWS]).toEqual(['mrs', 'issues', 'pipelines']);
  expect(GITLAB_VIEWS.map(view => GITLAB_LABELS[view])).toEqual(['Merge Requests', 'Issues', 'Pipelines']);
  expect(isGitlabView('mrs')).toBe(true);
  expect(isGitlabView('pulls')).toBe(false);
  expect(isGitlabView(undefined)).toBe(false);
});
