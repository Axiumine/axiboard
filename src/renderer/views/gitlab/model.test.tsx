// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's data: a state for each project, the remote a folder was given, and the views' names.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { prSavedRemote } from '../pull-requests/saved-remote';
import { gitlabTabState, resetGitlabTabStates, saveRemote, savedRemote } from './model';

beforeEach(() => { resetGitlabTabStates(); });
afterEach(() => { dropApi(); resetGitlabTabStates(); });

test('a project keeps one state while the app runs, and a reset forgets it', () => {
  const state = gitlabTabState('p1');
  expect(state).toEqual({ view: 'mrs', repositories: null, selectedRepo: null, repos: new Map<string, unknown>() });
  state.view = 'issues';
  expect(gitlabTabState('p1')).toBe(state);
  expect(gitlabTabState('p2')).not.toBe(state);
  resetGitlabTabStates();
  expect(gitlabTabState('p1').view).toBe('mrs');
});

test('the remote a folder was given is kept for the project, folder by folder, and apart from the one on GitHub', () => {
  const setChosenRemote = vi.fn(() => Promise.resolve({ ok: true as const }));
  setApi({ setChosenRemote });
  expect(savedRemote('p1', '/a')).toBeNull();
  saveRemote('p1', '/a', 'upstream');
  saveRemote('p1', '/b', 'origin');
  expect(savedRemote('p1', '/a')).toBe('upstream');
  expect(savedRemote('p1', '/b')).toBe('origin');
  expect(savedRemote('p2', '/a')).toBeNull();
  expect(prSavedRemote('p1', '/a')).toBeNull();
  // The main process keeps it, for every window and the phones.
  expect(setChosenRemote.mock.calls).toEqual([
    [{ projectId: 'p1', service: 'gitlab', path: '/a', remote: 'upstream' }],
    [{ projectId: 'p1', service: 'gitlab', path: '/b', remote: 'origin' }],
  ]);
});
