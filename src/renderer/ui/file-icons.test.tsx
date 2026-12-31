// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// FIX-10: the file icons come from the desktop's theme through the real module graph.
// R23g stopped publishing window.FILE_ICON_THEME, and shared's fileIconHtml
// fell back to the generic file.svg and folder.svg everywhere. This test loads no test
// mirror (testing/page-names publishes FILE_ICON_THEME and would hide the bug): it checks
// that the global is not there, then renders a Files tab tree and asks every view's
// helper for an icon.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileIconHtml } from './file-icons';
import { renderFileTree } from '../views/project-files/files-tab';
import type { FilesState } from '../views/project-files/files-tab';
import { pageDeps as gitChangesDeps } from '../views/git-changes/page-deps';
import { pageDeps as worktreesDeps } from '../views/worktrees/page-deps';
import { pageDeps as pullRequestsDeps } from '../views/pull-requests/page-deps';
import { unchecked } from '../../../testing/stand-in';
import { wireProjectPage } from '../app/wire/project-page';

wireProjectPage();

const iconOf = (html: string): string | undefined => /src="[^"]*\/([^/"]+)\.svg"/.exec(html)?.[1];

beforeAll(() => {
  expect(Reflect.get(globalThis, 'FILE_ICON_THEME')).toBeUndefined();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('file icons in the real renderer modules', () => {
  it('the renderer helper gives a file and a folder their theme icons', () => {
    expect(iconOf(fileIconHtml('main.ts'))).toBe('typescript');
    expect(iconOf(fileIconHtml('NOTES.md'))).toBe('markdown');
    expect(iconOf(fileIconHtml('src', { dir: true }))).toBe('folder-src');
    expect(iconOf(fileIconHtml('src', { dir: true, open: true }))).toBe('folder-src-open');
    expect(iconOf(fileIconHtml('something.unknownext'))).toBe('file');
    // A theme given by the caller still wins, null included (no theme: the plain icons).
    expect(iconOf(fileIconHtml('main.ts', { theme: null }))).toBe('file');
    expect(fileIconHtml('main.ts', { className: 'x' })).toContain('class="file-type-icon x"');
  });

  it('the Files tab tree draws a .ts file, a markdown file and a src folder with their icons', async () => {
    const listProjectDirectory = vi.fn(() =>
      Promise.resolve({
        ok: true,
        entries: [
          { name: 'src', relativePath: 'src', type: 'directory' },
          { name: 'NOTES.md', relativePath: 'NOTES.md', type: 'file' },
          { name: 'index.ts', relativePath: 'index.ts', type: 'file' },
        ],
      }),
    );
    vi.stubGlobal('api', { listProjectDirectory, platform: 'darwin' });
    const project = { id: 'demo-alpha', name: 'demo-alpha', root: '/work/demo-alpha' };
    const state: FilesState = {
      root: project.root,
      expanded: new Set(),
      selected: null,
      cache: new Map(),
      timeline: null,
      selecting: false,
      picked: new Set(),
      visibleRels: [],
    };
    const list = document.createElement('div');
    document.body.appendChild(list);
    await renderFileTree(unchecked(project), list, state);
    expect(listProjectDirectory).toHaveBeenCalledWith('/work/demo-alpha', '');
    const icons = Object.fromEntries([...list.querySelectorAll<HTMLElement>('.ws-file-row')].map((row): [string, string | undefined] => [String(row.dataset.rel), iconOf(row.querySelector('img.file-type-icon')?.outerHTML ?? '')]));
    expect(icons).toEqual({ src: 'folder-src', 'NOTES.md': 'markdown', 'index.ts': 'typescript' });
  });

  it('the Git changes, worktrees and pull requests views get the theme icons too', () => {
    expect(iconOf(gitChangesDeps.fileIconHtml('main.ts'))).toBe('typescript');
    expect(iconOf(gitChangesDeps.fileIconHtml('src', { dir: true, open: false }))).toBe('folder-src');
    expect(iconOf(worktreesDeps.fileIconHtml('main.ts'))).toBe('typescript');
    expect(iconOf(pullRequestsDeps.fileIconHtml('NOTES.md'))).toBe('markdown');
  });

  it('no renderer module but ui/file-icons.ts imports fileIconHtml from shared (it would draw without the theme)', () => {
    const root = join(__dirname, '..');
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) continue;
        const rel = relative(root, full).split('\\').join('/');
        if (rel === 'ui/file-icons.ts') continue;
        if (/import\s*\{[^}]*\bfileIconHtml\b[^}]*}\s*from\s*'[^']*shared\/src\/file-icons'/.test(readFileSync(full, 'utf8'))) offenders.push(rel);
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
