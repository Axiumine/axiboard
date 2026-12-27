// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote chosen for each repository (chosen-remotes.ts): main keeps it for every window and phone; what a window kept by
// itself, before main did, is handed over once.
// Run: npx vitest run src/renderer/views/git-workspace/chosen-remotes.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { callsOf } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { prSaveRemote, prSavedRemote } from '../pull-requests/saved-remote';
import { chooseRemote, chosenRemote, loadChosenRemotes, noteRemote, prRemotesKey } from './chosen-remotes';

const api = { setChosenRemote: vi.fn(), getChosenRemotes: vi.fn() };
const GITLAB_KEY = 'axiboard.gitlab.remotes.';
const save = (key: string, value: unknown): void => {
  localStorage.setItem(key, JSON.stringify(value));
};

/** A project of its own for each test: what was chosen is kept as long as the window. */
let projects = 0;
let P = '';

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  P = `p${++projects}`;
  api.setChosenRemote.mockResolvedValue({ ok: true });
  api.getChosenRemotes.mockResolvedValue([]);
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'api');
});

describe('a choice', () => {
  test('is of one repository of one project on one service, and main is told of it', () => {
    chooseRemote({ projectId: P, service: 'github', path: '/demo', remote: 'fork' });
    expect(chosenRemote('github', P, '/demo')).toBe('fork');
    expect(chosenRemote('gitlab', P, '/demo')).toBeNull();
    expect(chosenRemote('github', P, '/other')).toBeNull();
    expect(chosenRemote('github', 'another', '/demo')).toBeNull();
    expect(callsOf(api.setChosenRemote)).toEqual([[{ projectId: P, service: 'github', path: '/demo', remote: 'fork' }]]);
  });

  test('is one for the Pull Requests, Issues and Actions views', () => {
    prSaveRemote(P, '/demo', 'upstream');
    expect(prSavedRemote(P, '/demo')).toBe('upstream');
    expect(chosenRemote('github', P, '/demo')).toBe('upstream');
  });

  test('that main cannot keep holds in this window', async () => {
    api.setChosenRemote.mockRejectedValue(new Error('main is busy'));
    chooseRemote({ projectId: P, service: 'gitlab', path: '/demo', remote: 'mirror' });
    await Promise.resolve();
    expect(chosenRemote('gitlab', P, '/demo')).toBe('mirror');
  });

  test('made elsewhere is only noted', () => {
    noteRemote({ projectId: P, service: 'github', path: '/demo', remote: 'fork' });
    expect(chosenRemote('github', P, '/demo')).toBe('fork');
    expect(api.setChosenRemote).not.toHaveBeenCalled();
  });
});

describe('as the window opens', () => {
  test('main tells the choices', async () => {
    api.getChosenRemotes.mockResolvedValue([
      { projectId: P, service: 'github', path: '/a', remote: 'one' },
      { projectId: P, service: 'gitlab', path: '/b', remote: 'two' },
    ]);
    await loadChosenRemotes();
    expect(chosenRemote('github', P, '/a')).toBe('one');
    expect(chosenRemote('gitlab', P, '/b')).toBe('two');
  });

  test('main is given, as old ones, those this window kept of GitHub and of GitLab, before it is asked for all; they are not kept here any more', async () => {
    save(prRemotesKey(P), { '/a': 'fork', '/empty': '', '/odd': 3 });
    save(`${GITLAB_KEY}${P}`, { '/b': 'mirror' });
    save('something.else', { '/a': 'x' });
    await loadChosenRemotes();
    expect(callsOf(api.setChosenRemote)).toEqual(
      expect.arrayContaining([
        [{ projectId: P, service: 'github', path: '/a', remote: 'fork' }, true],
        [{ projectId: P, service: 'gitlab', path: '/b', remote: 'mirror' }, true],
      ]),
    );
    expect(api.setChosenRemote).toHaveBeenCalledTimes(2);
    expect(Object.keys(localStorage)).toEqual(['something.else']);
    expect(Math.max(...api.setChosenRemote.mock.invocationCallOrder)).toBeLessThan(Math.min(...api.getChosenRemotes.mock.invocationCallOrder));
  });

  test('one main refuses stays here for the next time; one that cannot be read goes', async () => {
    save(prRemotesKey(P), { '/a': 'fork', '/b': 'mirror' });
    localStorage.setItem(prRemotesKey('unreadable'), '{not json');
    api.setChosenRemote.mockImplementation(({ path }: { path: string }) => Promise.resolve(path === '/b' ? { error: 'The database is locked.' } : { ok: true }));
    await loadChosenRemotes();
    expect(Object.keys(localStorage)).toEqual([prRemotesKey(P)]);
  });

  test('a failure of main leaves the old ones, and what main knows is read all the same', async () => {
    save(prRemotesKey(P), { '/a': 'fork' });
    api.setChosenRemote.mockRejectedValue(new Error('main is busy'));
    api.getChosenRemotes.mockResolvedValue([{ projectId: P, service: 'github', path: '/a', remote: 'known' }]);
    await expect(loadChosenRemotes()).rejects.toThrow('main is busy');
    expect(chosenRemote('github', P, '/a')).toBe('known');
    expect(localStorage).toHaveLength(1);
  });

  test('an answer that is no list, and a page without these calls, choose nothing and lose nothing', async () => {
    api.getChosenRemotes.mockResolvedValue({ error: 'The database is locked.' });
    await loadChosenRemotes();
    save(prRemotesKey(P), { '/a': 'fork' });
    window.api = partly<typeof window.api>({});
    await loadChosenRemotes();
    chooseRemote({ projectId: P, service: 'github', path: '/c', remote: 'here' });
    expect(chosenRemote('github', P, '/a')).toBeNull();
    expect(chosenRemote('github', P, '/c')).toBe('here');
    expect(localStorage).toHaveLength(1);
  });
});
