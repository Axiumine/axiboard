// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tabs share (views/files-common): the chat mention of a file, "3 days ago", the icons, the platform
// hints, the apps Open With remembers, and the roots of a project's tabs with the path helpers.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
// The label of a folder's chip reads the project page's git state, which this test has not set up.
vi.mock('../project-page/folder-git', () => ({
  folderChipLabel: (_project: unknown, folder: { path: string; branch?: string }) => (folder.branch ? `${folder.path.split('/').pop()} · ${folder.branch}` : folder.path.split('/').pop()),
}));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { chatMentionFor } from './chat';
import { timelineAgo } from './format';
import { FICONS } from './icons';
import { filesKeyHint, isMacPlatform } from './keys';
import { OPEN_WITH_RECENT_KEY, recentOpenWithApps, rememberOpenWithApp } from './open-with';
import { entryNameOf, filesPathsCalls, filesRootFor, filesRoots, parentRelative, relativeIn } from './paths';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  delete (window as unknown as { api?: unknown }).api;
});

describe('chatMentionFor', () => {
  test('Claude gets an @-mention of the path inside the folder, quoted when it has a space', () => {
    expect(chatMentionFor('claude', '/work', '/work/src/a.ts')).toBe('@src/a.ts ');
    expect(chatMentionFor(undefined, '/work', '/work/my docs/a b.ts')).toBe('@"my docs/a b.ts" ');
    expect(chatMentionFor('claude', '/work', '/other/a.ts')).toBe('@/other/a.ts ');
    expect(chatMentionFor('claude', undefined, '/work/a.ts')).toBe('@/work/a.ts ');
  });

  test('a Windows path inside the folder is made relative too', () => {
    expect(chatMentionFor('claude', 'C:\\work', 'C:\\work\\src\\a.ts')).toBe('@src\\a.ts ');
  });

  test('Codex and OpenCode get the path itself, shell-quoted when it has a space', () => {
    expect(chatMentionFor('codex', '/work', '/work/src/a.ts')).toBe('src/a.ts ');
    expect(chatMentionFor('opencode', '/work', '/work/a b.ts')).toBe("'a b.ts' ");
    expect(chatMentionFor('codex', '/work', "/work/it's here.ts")).toBe("'it'\\''s here.ts' ");
  });
});

describe('timelineAgo', () => {
  const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
  const ago = (seconds: number) => timelineAgo(NOW - seconds * 1000);

  test('names the biggest unit that fits, singular for one', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(ago(30)).toBe('just now');
    expect(ago(60)).toBe('1 minute ago');
    expect(ago(150)).toBe('2 minutes ago');
    expect(ago(3600)).toBe('1 hour ago');
    expect(ago(5 * 3600)).toBe('5 hours ago');
    expect(ago(86400)).toBe('1 day ago');
    expect(ago(3 * 86400)).toBe('3 days ago');
    expect(ago(604800)).toBe('1 week ago');
    expect(ago(2592000)).toBe('1 month ago');
    expect(ago(2 * 31536000)).toBe('2 years ago');
  });

  test('a time in the future is just now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timelineAgo(NOW + 5000)).toBe('just now');
  });
});

describe('FICONS', () => {
  test('each icon is an SVG of the size asked, or of its own default size', () => {
    const names = Object.keys(FICONS);
    expect(names).toEqual(['newFile', 'newFolder', 'collapse', 'side', 'compare', 'chat', 'copy', 'cut', 'paste', 'explorer', 'more', 'expand', 'select']);
    for (const name of names) {
      const draw = must(FICONS[name]);
      expect(draw(20)).toMatch(/^<svg width="20" height="20" /);
      expect(draw()).toMatch(name === 'explorer' ? /^<svg width="15" height="15" / : /^<svg width="14" height="14" /);
      expect(draw()).toMatch(/<\/svg>$/);
    }
  });
});

describe('platform hints', () => {
  test('on a Mac the glyphs, elsewhere the words', () => {
    (window as unknown as { api: unknown }).api = { platform: 'darwin' };
    expect(isMacPlatform()).toBe(true);
    expect(filesKeyHint('⌘C', 'Ctrl+C')).toBe('⌘C');
    (window as unknown as { api: unknown }).api = { platform: 'linux' };
    expect(isMacPlatform()).toBe(false);
    expect(filesKeyHint('⌘C', 'Ctrl+C')).toBe('Ctrl+C');
  });
});

describe('Open With', () => {
  beforeEach(() => localStorage.clear());

  test('the apps picked last, newest first, five at most, each once', () => {
    expect(recentOpenWithApps()).toEqual([]);
    for (const n of [1, 2, 3, 4, 5, 6]) rememberOpenWithApp({ path: `/Apps/${n}.app`, name: `App ${n}` });
    expect(recentOpenWithApps().map((a) => a.name)).toEqual(['App 6', 'App 5', 'App 4', 'App 3', 'App 2']);
    rememberOpenWithApp({ path: '/Apps/3.app', name: 'App 3' });
    expect(recentOpenWithApps().map((a) => a.name)).toEqual(['App 3', 'App 6', 'App 5', 'App 4', 'App 2']);
  });

  test('entries without a path or a name, and a saved list that is not JSON, count for nothing', () => {
    localStorage.setItem(OPEN_WITH_RECENT_KEY, JSON.stringify([{ path: '/a', name: 'A' }, { path: '/b' }, null, { name: 'C' }]));
    expect(recentOpenWithApps()).toEqual([{ path: '/a', name: 'A' }]);
    localStorage.setItem(OPEN_WITH_RECENT_KEY, '{broken');
    expect(recentOpenWithApps()).toEqual([]);
  });
});

describe('the roots of a project\'s tabs', () => {
  const project = {
    id: 'p1', root: '/work/demo',
    folders: [
      { path: '/work/demo' },
      { path: '/work/other' },
      { path: '/work/wt', mode: 'worktree', branch: 'feature' },
      { path: '/work/other' },
      null,
      undefined,
      { path: '' },
    ],
  };

  test('the project first, then each folder once, a worktree as such', () => {
    const roots = filesRoots(project);
    expect(roots.map((r) => [r.path, r.label, r.kind])).toEqual([
      ['/work/demo', 'Project', 'project'],
      ['/work/other', 'other', 'folder'],
      ['/work/wt', 'wt · feature', 'worktree'],
    ]);
    expect(roots[1]?.folder).toEqual({ path: '/work/other' });
    expect(filesRoots({ id: 'p2', root: '/r' }).map((r) => r.path)).toEqual(['/r']);
  });

  test('the root that holds a path is the deepest one; a path outside any is none', () => {
    const nested = { id: 'p1', root: '/work', folders: [{ path: '/work/demo' }, { path: 'C:\\win' }] };
    expect(filesRootFor(nested, '/work/demo/src/a.ts')).toBe('/work/demo');
    expect(filesRootFor(nested, '/work/demo')).toBe('/work/demo');
    expect(filesRootFor(nested, '/work/x.ts')).toBe('/work');
    expect(filesRootFor(nested, 'C:\\win\\a.ts')).toBe('C:\\win');
    expect(filesRootFor(nested, '/workshop/a.ts')).toBeNull();
  });

  test('relative paths, the parent of one, and the name of an entry (the root\'s for the root itself)', () => {
    expect(relativeIn('/work', '/work')).toBe('');
    expect(relativeIn('/work', '/work/src/a.ts')).toBe('src/a.ts');
    expect(parentRelative('src/lib/a.ts')).toBe('src/lib');
    expect(parentRelative('src\\a.ts')).toBe('src');
    expect(parentRelative('a.ts')).toBe('');
    expect(entryNameOf('src/a.ts', '/work')).toBe('a.ts');
    expect(entryNameOf('', '/work/demo')).toBe('demo');
  });

  test('the calls out of the module are the project page\'s label and the basename', () => {
    expect(filesPathsCalls.pathBasename('/work/demo/a.ts')).toBe('a.ts');
    expect(filesPathsCalls.folderChipLabel({ id: 'p', root: '/r' }, { path: '/r/wt' })).toBe('wt');
  });
});
