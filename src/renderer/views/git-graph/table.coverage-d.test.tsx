// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph table's avatars (whether they are on, the URL of an address, the ones asked for) and its ancestor walk;
// the rest of table.tsx's functions are in table.coverage-b.test.tsx.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import * as Data from './data';
import { gitGraphNewSlice } from './state';
import { gitGraphAvatarUrlFor, gitGraphAvatarsEnabled, gitGraphIsAncestor } from './table';
import { gitGraphQueueAvatarFetch } from './avatar-fetch';
import { makeState, project, row } from './table.coverage-b.scenarios';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

beforeEach(() => {
  Reflect.set(window, 'api', {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('avatars', () => {
  test("on by the repository's own setting, else by the global one", () => {
    const state = makeState();
    expect(gitGraphAvatarsEnabled(state)).toBe(false);
    state.globalFetchAvatars = true;
    expect(gitGraphAvatarsEnabled(state)).toBe(true);
    state.repoConfig = { fetchAvatars: false };
    expect(gitGraphAvatarsEnabled(state)).toBe(false);
    state.repoConfig = { fetchAvatars: true };
    state.globalFetchAvatars = false;
    expect(gitGraphAvatarsEnabled(state)).toBe(true);
    state.repoConfig = {};
    expect(gitGraphAvatarsEnabled(state, Object.assign(gitGraphNewSlice('/w/a'), { repoConfig: { fetchAvatars: false } }))).toBe(false);
    expect(gitGraphAvatarsEnabled(state)).toBe(false);
  });

  test('the URL known for an e-mail address, in any case', () => {
    const state = makeState();
    state.avatarCache = new Map<string, string | null>([
      ['a@x.org', 'https://img.example/a'],
      ['n@x.org', null],
    ]);
    expect(gitGraphAvatarUrlFor(state, ' A@X.org ')).toBe('https://img.example/a');
    expect(gitGraphAvatarUrlFor(state, 'n@x.org')).toBeNull();
    expect(gitGraphAvatarUrlFor(state, 'none@x.org')).toBeNull();
    expect(gitGraphAvatarUrlFor(state, '')).toBeNull();
    expect(gitGraphAvatarUrlFor(state, undefined)).toBeNull();
    Reflect.set(state, 'avatarCache', null);
    expect(gitGraphAvatarUrlFor(state, 'a@x.org')).toBeNull();
  });

  describe('gitGraphQueueAvatarFetch', () => {
    const settle = () =>
      act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    let fetched: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      fetched = vi.fn(() => Promise.resolve({ ok: true, url: 'https://img.example/a.png' }));
      Reflect.set(window, 'api', { getGitGraphAvatarUrl: fetched });
      vi.spyOn(Data, 'gitGraphStillActive').mockReturnValue(true);
    });

    test('asks once for an address, through the repository given or the selected one, and keeps what it gets', async () => {
      const state = makeState();
      const body = document.createElement('div');
      document.body.appendChild(body);
      gitGraphQueueAvatarFetch({ project, state, body }, ' A@X.org ', '/w/b');
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org', '/w/b');
      expect(fetched).toHaveBeenCalledTimes(1);
      expect(fetched).toHaveBeenCalledWith('p1', '/w/b', ' A@X.org ');
      await settle();
      expect(state.avatarCache.get('a@x.org')).toBe('https://img.example/a.png');
      expect(state.avatarPending.has('a@x.org')).toBe(false);
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org');
      expect(fetched).toHaveBeenCalledTimes(1);
      gitGraphQueueAvatarFetch({ project, state, body }, 'c@x.org');
      expect(fetched).toHaveBeenLastCalledWith('p1', '/w/a', 'c@x.org');
      body.remove();
    });

    test('an answer that is not ok has no URL; a tab that went away or is not shown is not redrawn', async () => {
      const state = makeState();
      fetched.mockResolvedValueOnce({ ok: false, url: 'x' }).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ok: true });
      const body = document.createElement('div');
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org');
      gitGraphQueueAvatarFetch({ project, state, body }, 'b@x.org');
      document.body.appendChild(body);
      vi.spyOn(Data, 'gitGraphStillActive').mockReturnValue(false);
      gitGraphQueueAvatarFetch({ project, state, body }, 'c@x.org');
      await settle();
      expect([...state.avatarCache]).toEqual([
        ['a@x.org', null],
        ['b@x.org', null],
        ['c@x.org', null],
      ]);
      body.remove();
    });

    test('no address, no cache or no repository to ask through: nothing is asked', () => {
      const state = makeState();
      const body = document.createElement('div');
      gitGraphQueueAvatarFetch({ project, state, body }, '');
      Reflect.set(state, 'avatarCache', undefined);
      Reflect.set(state, 'avatarPending', undefined);
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org', '/w/gone');
      expect(state.avatarCache).toEqual(new Map());
      expect(state.avatarPending).toEqual(new Set());
      expect(fetched).not.toHaveBeenCalled();
      state.repositories = null;
      gitGraphQueueAvatarFetch({ project, state, body }, 'a@x.org');
      expect(fetched).not.toHaveBeenCalled();
    });
  });
});

describe('gitGraphIsAncestor', () => {
  const rows = [row('d', { parents: ['c', 'b'] }), row('c', { parents: ['a'] }), row('b', { parents: ['a', 'c'] }), row('a', { parents: undefined })];

  test('a parent, an indirect parent, a commit that is not one, and a history that is not loaded', () => {
    expect(gitGraphIsAncestor(rows, 'c', 'd')).toBe(true);
    expect(gitGraphIsAncestor(rows, 'a', 'd')).toBe(true);
    expect(gitGraphIsAncestor(rows, 'd', 'a')).toBe(false);
    expect(gitGraphIsAncestor(rows, 'x', 'd')).toBe(false);
    expect(gitGraphIsAncestor(rows, 'a', 'unknown')).toBe(false);
    expect(gitGraphIsAncestor(null, 'a', 'd')).toBe(false);
    expect(gitGraphIsAncestor(undefined, 'a', 'd')).toBe(false);
  });
});
