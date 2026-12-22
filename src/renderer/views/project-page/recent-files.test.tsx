// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// recent-files.ts: the project's recently added files, listed by main and reused for a while, and the list as markup.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./tabs-page', () => ({ lexical: { filesListTtlMs: () => 1000 } }));

import { loadRecentFiles, recentFileDir, recentFilesByProject, recentFilesHtml } from './recent-files';
import type { RecentFile } from './recent-files';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';
import { nth } from '../../../../testing/nth';

const project = partly<ShellProject>({ id: 'p1' });
const api = { listRecentProjectFiles: vi.fn() };
const file = (relativePath: string, name: string): RecentFile => ({ relativePath, name, added: Date.UTC(2026, 0, 2) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  recentFilesByProject.clear();
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('loadRecentFiles', () => {
  test('lists the files, keeps the answer and shares one request among the callers waiting for it', async () => {
    api.listRecentProjectFiles.mockResolvedValue({ ok: true, files: [file('a.md', 'a.md')] });
    const first = loadRecentFiles(project);
    expect(loadRecentFiles(project)).toBe(first);
    expect(recentFilesByProject.get('p1')).toMatchObject({ at: 0, files: null, error: null });
    const entry = await first;
    expect(entry).toEqual({ at: 100_000, files: [file('a.md', 'a.md')], error: null });
    expect(recentFilesByProject.get('p1')).toBe(entry);
    expect(api.listRecentProjectFiles).toHaveBeenCalledTimes(1);
    expect(api.listRecentProjectFiles).toHaveBeenCalledWith('p1');
  });

  test('reuses the answer until its time is up, then lists again while the old files stay in view', async () => {
    api.listRecentProjectFiles.mockResolvedValue({ ok: true, files: [file('a.md', 'a.md')] });
    const entry = await loadRecentFiles(project);
    vi.setSystemTime(100_500);
    expect(await loadRecentFiles(project)).toBe(entry);
    expect(api.listRecentProjectFiles).toHaveBeenCalledTimes(1);
    vi.setSystemTime(101_500);
    api.listRecentProjectFiles.mockResolvedValue({ ok: true, files: [] });
    const next = loadRecentFiles(project);
    expect(recentFilesByProject.get('p1')?.files).toEqual(entry.files);
    expect((await next).files).toEqual([]);
    expect(api.listRecentProjectFiles).toHaveBeenCalledTimes(2);
  });

  test('keeps why the listing failed: the message of the answer, a default, or the one of a throw', async () => {
    api.listRecentProjectFiles.mockResolvedValue({ ok: false, error: 'no folder' });
    expect(await loadRecentFiles(project)).toMatchObject({ files: [], error: 'no folder' });
    recentFilesByProject.clear();
    api.listRecentProjectFiles.mockResolvedValue(undefined);
    expect(await loadRecentFiles(project)).toMatchObject({ files: [], error: 'Could not list the files.' });
    recentFilesByProject.clear();
    api.listRecentProjectFiles.mockRejectedValue(new Error('offline'));
    expect(await loadRecentFiles(project)).toMatchObject({ files: [], error: 'offline' });
  });
});

describe('recentFileDir', () => {
  test('is the folder of the file, without its separator', () => {
    expect(recentFileDir(file('docs/guide/a.md', 'a.md'))).toBe('docs/guide');
    expect(recentFileDir(file('docs\\a.md', 'a.md'))).toBe('docs');
    expect(recentFileDir(file('a.md', 'a.md'))).toBe('');
  });
});

describe('recentFilesHtml', () => {
  test('says it is looking until the first answer', () => {
    expect(recentFilesHtml(project)).toContain('Looking for files');
    recentFilesByProject.set('p1', { at: 0, files: null, error: null });
    expect(recentFilesHtml(project)).toContain('Looking for files');
  });

  test('says why the listing failed, escaped', () => {
    recentFilesByProject.set('p1', { at: 1, files: [], error: '<b>bad</b>' });
    expect(recentFilesHtml(project)).toContain('&lt;b&gt;bad&lt;/b&gt;');
  });

  test('says there is nothing yet', () => {
    recentFilesByProject.set('p1', { at: 1, files: [], error: null });
    expect(recentFilesHtml(project)).toContain('Nothing yet besides the brief');
  });

  test('draws a row for each file, with its folder when it has one, escaped', () => {
    recentFilesByProject.set('p1', { at: 1, files: [file('docs/a&b.md', 'a&b.md'), file('c.md', 'c.md')], error: null });
    const root = new DOMParser().parseFromString(recentFilesHtml(project), 'text/html').body;
    const rows = root.querySelectorAll<HTMLElement>('.ws-recent-file');
    expect(rows).toHaveLength(2);
    const [withDir, plain] = [nth(rows, 0), nth(rows, 1)];
    expect(withDir.dataset.rel).toBe('docs/a&b.md');
    expect(withDir.querySelector('.ws-recent-file-name')?.textContent).toBe('a&b.md');
    expect(withDir.querySelector('.ws-recent-file-dir')?.textContent).toBe('docs');
    expect(plain.querySelector('.ws-recent-file-dir')).toBeNull();
    expect(plain.querySelector('.ws-card-meta')?.textContent).not.toBe('');
  });
});
