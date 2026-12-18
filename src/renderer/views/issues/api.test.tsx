// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view's calls to main: an answer, or an error in words, never a throw.
// Run: npx vitest run src/renderer/views/issues/api.test.tsx
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ask, previewer, withRemote } from './api';

const api = { getIssues: vi.fn(), editIssue: vi.fn(), renderPullRequestMarkdown: vi.fn() };

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { api: unknown }).api = api;
});

describe('ask', () => {
  test('calls the method with the project, the folder and the options, and answers what main answered', async () => {
    api.getIssues.mockResolvedValue({ ok: true, items: [] });
    expect(await ask('getIssues', 'p1', '/code/widgets', { query: 'is:open' })).toEqual({ ok: true, items: [] });
    expect(api.getIssues).toHaveBeenCalledExactlyOnceWith('p1', '/code/widgets', { query: 'is:open' });
  });

  test('no answer is an error in words', async () => {
    api.getIssues.mockResolvedValue(null);
    expect(await ask('getIssues', 'p1', '/code/widgets', {})).toEqual({ error: 'No answer from Axiboard.' });
  });

  test('a rejection is the error of the rejection', async () => {
    api.editIssue.mockRejectedValue(new Error('Broke'));
    expect(await ask('editIssue', 'p1', '/code/widgets', {})).toEqual({ error: 'Broke' });
  });

  test('a method this version does not have is an error, not a throw', async () => {
    const answer = await ask('getIssueTemplates', 'p1', '/code/widgets', {});
    expect(typeof answer.error).toBe('string');
    expect(answer.error).toBeTruthy();
  });
});

describe('withRemote', () => {
  test('names the remote first when one was chosen', () => {
    expect(withRemote('origin', { query: 'x' })).toEqual({ remote: 'origin', query: 'x' });
    expect(withRemote('origin')).toEqual({ remote: 'origin' });
  });

  test('leaves the options as they are when main is to choose', () => {
    const opts = { query: 'x' };
    expect(withRemote(null, opts)).toBe(opts);
    expect(withRemote(null)).toEqual({});
  });
});

describe('previewer', () => {
  test('asks GitHub to render a text, naming the remote when there is one', async () => {
    api.renderPullRequestMarkdown.mockResolvedValue({ ok: true, html: '<p>x</p>' });
    expect(await previewer('p1', '/code/widgets', 'origin')('**x**')).toEqual({ ok: true, html: '<p>x</p>' });
    expect(api.renderPullRequestMarkdown).toHaveBeenCalledWith('p1', '/code/widgets', { remote: 'origin', text: '**x**' });
    await previewer('p1', '/code/widgets', null)('y');
    expect(api.renderPullRequestMarkdown).toHaveBeenLastCalledWith('p1', '/code/widgets', { text: 'y' });
  });
});
