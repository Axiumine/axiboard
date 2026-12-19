// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calls to main: an answer, no answer and a rejection are all answers in words, never a throw.
import { afterEach, expect, test, vi } from 'vitest';
import { ask } from './api';

afterEach(() => { delete (window as unknown as { api?: unknown }).api; });

test('asks main with the project, the folder and the options, and gives the answer as it is', async () => {
  const getGitlabMergeRequests = vi.fn(() => Promise.resolve({ ok: true, items: [] }));
  (window as unknown as { api: unknown }).api = { getGitlabMergeRequests };
  expect(await ask('getGitlabMergeRequests', 'p1', '/code', { state: 'opened' })).toEqual({ ok: true, items: [] });
  expect(getGitlabMergeRequests).toHaveBeenCalledWith('p1', '/code', { state: 'opened' });
});

test('no answer is an error in words, and so is a rejection', async () => {
  (window as unknown as { api: unknown }).api = { getGitlabMergeRequest: vi.fn(() => Promise.resolve(null)), editGitlabMergeRequest: vi.fn(() => Promise.reject(new Error('Not a folder of this project'))) };
  expect(await ask('getGitlabMergeRequest', 'p1', '/code', {})).toEqual({ error: 'No answer from Axiboard.' });
  expect(await ask('editGitlabMergeRequest', 'p1', '/code', {})).toEqual({ error: 'Not a folder of this project' });
});
