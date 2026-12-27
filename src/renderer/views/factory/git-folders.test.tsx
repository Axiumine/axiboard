// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PProject } from '../projects/types';
import { gitFoldersOf, useGitFolders } from './git-folders';
import { restoreApi } from './panels.scenarios';

afterEach(restoreApi);

/** A window.api with just the calls the test gives. */
const installApi = (api: object): void => {
  Object.assign(window, { api: api });
};

const project = (folders?: { path: string }[]): PProject => ({ id: 'p1', name: 'Shop', root: '/work', sessions: [], ...(folders ? { folders } : {}) });

describe('gitFoldersOf', () => {
  test('keeps the folders git says are repositories', () => {
    const answer = { ok: true, byPath: { '/a': { git: true }, '/b': { git: false }, '/c': {} } };
    expect(gitFoldersOf(['/a', '/b', '/c', '/d'], answer)).toEqual(['/a']);
  });

  test('keeps them all when git did not answer', () => {
    expect(gitFoldersOf(['/a', '/b'], null)).toEqual(['/a', '/b']);
    expect(gitFoldersOf(['/a'], { ok: false })).toEqual(['/a']);
  });
});

describe('useGitFolders', () => {
  test('answers null while git is asked, then the git folders', async () => {
    const getProjectGitStatus = vi.fn().mockResolvedValue({ ok: true, byPath: { '/a': { git: true }, '/b': { git: false } } });
    installApi({ getProjectGitStatus });
    const { result } = renderHook(() => useGitFolders(project([{ path: '/a' }, { path: '/b' }])));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual(['/a']));
    expect(getProjectGitStatus).toHaveBeenCalledWith('p1', {});
  });

  test('a project with no attached folders has none', async () => {
    installApi({ getProjectGitStatus: vi.fn().mockResolvedValue({ ok: true, byPath: {} }) });
    const { result } = renderHook(() => useGitFolders(project()));
    await waitFor(() => expect(result.current).toEqual([]));
  });

  test('falls back to every folder when git fails or is not there', async () => {
    installApi({ getProjectGitStatus: vi.fn().mockRejectedValue(new Error('no')) });
    const first = renderHook(() => useGitFolders(project([{ path: '/a' }, { path: '/b' }])));
    await waitFor(() => expect(first.result.current).toEqual(['/a', '/b']));
    installApi({});
    const second = renderHook(() => useGitFolders(project([{ path: '/a' }])));
    await waitFor(() => expect(second.result.current).toEqual(['/a']));
  });

  test('asks again, and is null meanwhile, when the folders change', async () => {
    installApi({ getProjectGitStatus: vi.fn().mockResolvedValue({ ok: true, byPath: { '/a': { git: true }, '/b': { git: true } } }) });
    const { result, rerender } = renderHook(({ folders }) => useGitFolders(project(folders)), { initialProps: { folders: [{ path: '/a' }] } });
    await waitFor(() => expect(result.current).toEqual(['/a']));
    rerender({ folders: [{ path: '/a' }, { path: '/b' }] });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual(['/a', '/b']));
  });

  test('drops an answer that comes after the view is gone', async () => {
    const pending: { answer: ((value: unknown) => void) | null } = { answer: null };
    installApi({
      getProjectGitStatus: vi.fn(
        () =>
          new Promise((resolve) => {
            pending.answer = resolve;
          }),
      ),
    });
    const { result, unmount } = renderHook(() => useGitFolders(project([{ path: '/a' }])));
    await waitFor(() => expect(result.current).toBeNull());
    unmount();
    pending.answer?.({ ok: true, byPath: { '/a': { git: true } } });
    await Promise.resolve();
    expect(result.current).toBeNull();
  });
});
