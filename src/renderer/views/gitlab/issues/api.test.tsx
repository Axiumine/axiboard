// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab Issues view's calls to main: an answer, or an error in words, never a throw.
import { beforeEach, expect, test, vi } from 'vitest';
import { ask } from './api';

const api = { getGitlabIssues: vi.fn(), editGitlabIssue: vi.fn() };

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { api: unknown }).api = api;
});

test('calls the method with the project, the folder and the options, and answers what main answered', async () => {
  api.getGitlabIssues.mockResolvedValue({ ok: true, items: [] });
  expect(await ask('getGitlabIssues', 'p1', '/code/widgets', { page: 1 })).toEqual({ ok: true, items: [] });
  expect(api.getGitlabIssues).toHaveBeenCalledExactlyOnceWith('p1', '/code/widgets', { page: 1 });
});

test('no answer is an error in words, a rejection is the error of the rejection', async () => {
  api.getGitlabIssues.mockResolvedValue(null);
  expect(await ask('getGitlabIssues', 'p1', '/code/widgets', {})).toEqual({ error: 'No answer from Axiboard.' });
  api.editGitlabIssue.mockRejectedValue(new Error('Broke'));
  expect(await ask('editGitlabIssue', 'p1', '/code/widgets', {})).toEqual({ error: 'Broke' });
});

test('a method this version does not have is an error, not a throw', async () => {
  const answer = await ask('getGitlabIssueTemplates', 'p1', '/code/widgets', {});
  expect(answer.error).toBeTruthy();
});
