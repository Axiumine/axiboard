// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changed files of a pull request (files.tsx), live: a file's diff and each reason it has none, the tools over the files, the
// tree and the list, folders, Viewed boxes, the search's marks, and the diff read for a file GitHub gave no patch for.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { FilesTools, PrFiles, PrPatch } from './files';
import type { FilesLive } from './files';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import { prParseSearch } from './search';
import type { Answer, FilesEntry, PrFile, TextDiff } from './tab';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const file = (path: string, extra: Partial<PrFile> = {}): PrFile => ({ path, status: 'modified', insertions: 2, deletions: 1, patch: '@@ -1 +1 @@\n-a\n+b', ...extra });
const el = (selector: string): HTMLElement => first(document, selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];

type DiffAnswer = TextDiff & Answer;
type LiveMocks = {
  repaint: Mock<FilesLive['repaint']>;
  retry: Mock<FilesLive['retry']>;
  onView: Mock<FilesLive['onView']>;
  onViewed: Mock<NonNullable<FilesLive['onViewed']>>;
  loadDiff: Mock<(file: PrFile) => Promise<DiffAnswer> | DiffAnswer>;
};

function makeLive(): LiveMocks {
  return {
    repaint: vi.fn<FilesLive['repaint']>(),
    retry: vi.fn<FilesLive['retry']>(),
    onView: vi.fn<FilesLive['onView']>(),
    onViewed: vi.fn<NonNullable<FilesLive['onViewed']>>(),
    loadDiff: vi.fn<(file: PrFile) => Promise<DiffAnswer> | DiffAnswer>(),
  };
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  pageHas.gitDiffLines = true;
  pageHas.fileIcons = true;
  pageHas.changeTree = true;
});

describe("a file's diff", () => {
  test("GitHub's patch, or the one read for the file, as colored lines; plain text on a page without them", () => {
    expect(render(<PrPatch file={file('a.ts')} />).container.querySelector('pre.git-diff')).not.toBeNull();
    expect(render(<PrPatch file={file('a.ts', { patch: '', textDiff: { patch: '+read' } })} />).container.querySelector('pre')?.textContent).toContain('read');
    pageHas.gitDiffLines = false;
    expect(render(<PrPatch file={file('a.ts')} />).container.querySelector('pre')?.textContent).toBe('@@ -1 +1 @@\n-a\n+b');
  });

  test('a diff being read says so, but only for a file that can be read', () => {
    const needs = file('a.ts', { patch: '', textDiff: { loading: true } });
    expect(render(<PrPatch file={needs} />).container.textContent).toContain('Reading the file from GitHub');
    const large = file('b.ts', { patch: '', tooLarge: true, textDiff: { loading: true } });
    expect(render(<PrPatch file={large} />).container.textContent).toContain('too large to show them all');
  });

  test('a diff that could not be read says why and offers Retry, but only for a file that can be read', () => {
    const onRetry = vi.fn();
    const failed = file('a.ts', { patch: '', textDiff: { error: 'HTTP 502' } });
    const { container } = render(<PrPatch file={failed} onRetry={onRetry} />);
    expect(container.querySelector('.is-error span')?.textContent).toBe('HTTP 502');
    fireEvent.click(first(container, '[data-act="diff-retry"]'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    const large = file('b.ts', { patch: '', tooLarge: true, textDiff: { error: 'x' } });
    expect(render(<PrPatch file={large} />).container.textContent).not.toContain('HTTP');
  });

  test('each reason a file has no diff', () => {
    const note = (extra: Partial<PrFile>): string | null => render(<PrPatch file={file('a.bin', { patch: '', ...extra })} />).container.querySelector('.pr-file-note')?.textContent ?? null;
    expect(note({})).toBe('A binary file, or a diff GitHub does not show.');
    expect(note({ tooLarge: true })).toBe("This pull request's diffs are too large to show them all here.");
    expect(note({ status: 'renamed', insertions: 0, deletions: 0 })).toBe('Renamed, nothing else changed.');
    expect(note({ status: 'renamed', insertions: 1, deletions: 0 })).toBe('A binary file, or a diff GitHub does not show.');
    expect(note({ textDiff: { binary: true } })).toBe('A binary file.');
    expect(note({ textDiff: { tooLarge: true } })).toBe('This file is too large to show its diff here.');
    expect(note({ textDiff: { ok: true } })).toBe('Its text did not change.');
  });
});

describe('the tools over the files', () => {
  test('each button asks for its own thing, and the chosen view is lit', () => {
    const calls = { expand: vi.fn(), collapse: vi.fn(), view: vi.fn() };
    render(<FilesTools view="list" onExpandAll={calls.expand} onCollapseAll={calls.collapse} onView={calls.view} />);
    fireEvent.click(el('[data-act="files-expand-all"]'));
    fireEvent.click(el('[data-act="files-collapse-all"]'));
    fireEvent.click(el('[data-act="files-view"][data-view="tree"]'));
    expect(calls.expand).toHaveBeenCalledTimes(1);
    expect(calls.collapse).toHaveBeenCalledTimes(1);
    expect(calls.view).toHaveBeenCalledWith('tree');
    expect(el('[data-view="list"]').getAttribute('aria-pressed')).toBe('true');
    expect(el('[data-view="tree"]').className).not.toContain('on');
  });

  test('without handlers they are markup', () => {
    render(<FilesTools view="tree" />);
    fireEvent.click(el('[data-act="files-expand-all"]'));
    fireEvent.click(el('[data-view="list"]'));
    expect(el('[data-view="tree"]').className).toContain('on');
  });
});

describe('the files of a pull request', () => {
  const entry = (files: PrFile[], extra: Partial<FilesEntry> = {}): FilesEntry => ({ files, ...extra });

  test('reading, failing with Retry, and nothing changed', () => {
    expect(render(<PrFiles entry={null} />).container.textContent).toContain('Reading the changed files');
    expect(render(<PrFiles entry={{ loading: true }} />).container.textContent).toContain('Reading the changed files');
    const live = makeLive();
    const failed = render(<PrFiles entry={{ error: 'offline' }} live={live} />).container;
    fireEvent.click(first(failed, '[data-act="files-retry"]'));
    expect(live.retry).toHaveBeenCalledTimes(1);
    fireEvent.click(first(render(<PrFiles entry={{ error: 'offline' }} />).container, '[data-act="files-retry"]'));
    expect(render(<PrFiles entry={{}} />).container.textContent).toBe('No files changed.');
  });

  test('the head counts the files and lines, says when GitHub cut the list, and counts viewed ones', () => {
    const noLines = file('src/a.ts');
    delete noLines.insertions;
    delete noLines.deletions;
    const files = [noLines, file('src/b.ts')];
    const { container } = render(<PrFiles entry={entry(files, { truncated: true })} viewed={{ 'src/a.ts': 'VIEWED', 'src/b.ts': 'DISMISSED' }} />);
    expect(container.querySelector('.pr-files-head')?.textContent).toContain('2 files changed');
    expect(container.querySelector('.pr-add')?.textContent).toBe('+2');
    expect(container.querySelector('.pr-files-note')?.textContent).toContain('3000');
    expect(container.querySelector('.pr-viewed-count')?.textContent).toBe('1 of 2 viewed');
    expect(container.querySelectorAll('.pr-viewed.is-dismissed')).toHaveLength(1);
    expect(container.querySelectorAll('.pr-file.is-viewed')).toHaveLength(1);
  });

  test('a tree has its folders, a list has none; a folder closes and opens through the view', () => {
    const live = makeLive();
    const closed = new Set<string>();
    const files = [file('src/a.ts'), file('src/deep/b.ts'), file('README.md', { status: 'added' })];
    const { container } = render(<PrFiles entry={entry(files)} closedFolders={closed} live={live} />);
    expect(container.querySelectorAll('.pr-folder').length).toBeGreaterThan(0);
    const folder = first(container, '.pr-folder');
    const key = String(folder.getAttribute('data-folder'));
    fireEvent.click(folder);
    expect(closed.has(key)).toBe(true);
    fireEvent.click(folder);
    expect(closed.has(key)).toBe(false);
    expect(live.repaint).toHaveBeenCalledTimes(2);
    expect(render(<PrFiles entry={entry(files)} view="list" />).container.querySelector('.pr-folder')).toBeNull();
    fireEvent.click(first(render(<PrFiles entry={entry(files)} />).container, '.pr-folder'));
  });

  test('Expand all opens every diff and folder, Collapse all closes the diffs, a view change is stored and told once', () => {
    const live = makeLive();
    const open = new Set<string>();
    const closed = new Set(['src']);
    render(<PrFiles entry={entry([file('src/a.ts'), file('b.ts')])} open={open} closedFolders={closed} live={live} />);
    fireEvent.click(el('[data-act="files-expand-all"]'));
    expect([...open].sort((a, b) => a.localeCompare(b))).toEqual(['b.ts', 'src/a.ts']);
    expect(closed.size).toBe(0);
    fireEvent.click(el('[data-act="files-collapse-all"]'));
    expect(open.size).toBe(0);
    expect(live.repaint).toHaveBeenCalledTimes(2);
    fireEvent.click(el('[data-view="tree"]'));
    expect(live.onView).not.toHaveBeenCalled();
    fireEvent.click(el('[data-view="list"]'));
    expect(live.onView).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('pullRequests.fileView')).toBe('list');
  });

  test("a page without the Changes tab's tree gives a list, and one without file icons has no icons", () => {
    pageHas.changeTree = false;
    pageHas.fileIcons = false;
    const { container } = render(<PrFiles entry={entry([file('src/a.ts')])} />);
    expect(container.querySelector('.pr-folder')).toBeNull();
    expect(container.querySelector('.pr-file')).not.toBeNull();
  });
});

describe('a file', () => {
  const open = (files: PrFile[], extra: object = {}) => render(<PrFiles entry={{ files }} view="list" live={makeLive()} {...extra} />);

  test('its name, directory, letter and old name; a click opens its diff and another hides it again', () => {
    const live = makeLive();
    const openPaths = new Set<string>();
    render(<PrFiles entry={{ files: [file('src/new.ts', { status: 'renamed', oldPath: 'src/old.ts' }), file('top.ts', { status: 'weird' })] }} view="list" open={openPaths} live={live} />);
    const [first, second] = unchecked<[HTMLElement, HTMLElement]>(all('.pr-file'));
    expect(first.querySelector('.pr-file-name')?.textContent).toBe('new.ts');
    expect(first.querySelector('.pr-file-dir')?.textContent).toContain('src');
    expect(first.querySelector('.pr-file-from')?.textContent).toBe('from src/old.ts');
    expect(first.getAttribute('title')).toBe('src/old.ts → src/new.ts');
    expect(first.querySelector('.git-file-code')?.textContent).toBe('R');
    expect(second.querySelector('.git-file-code')?.textContent).toBe('M');
    expect(second.querySelector('.pr-file-dir')?.textContent).toBe('');
    expect(el('[data-diff="0"]').hidden).toBe(true);
    fireEvent.click(first);
    expect(openPaths.has('src/new.ts')).toBe(true);
    expect(el('[data-diff="0"]').hidden).toBe(false);
    expect(el('[data-diff="0"] pre')).not.toBeNull();
    fireEvent.click(first);
    expect(openPaths.has('src/new.ts')).toBe(false);
    expect(el('[data-diff="0"]').hidden).toBe(true);
    expect(el('[data-diff="0"] pre')).not.toBeNull();
  });

  test('a file with no status has an M', () => {
    const bare = file('x.ts');
    delete bare.status;
    open([bare]);
    expect(el('.git-file-code').textContent).toBe('M');
  });

  test('the Viewed box tells the view, and a file with none has no box', () => {
    const live = makeLive();
    render(<PrFiles entry={{ files: [file('a.ts')] }} view="list" viewed={{}} live={live} />);
    fireEvent.click(el('[data-viewed="0"]'));
    expect(live.onViewed).toHaveBeenCalledWith(expect.objectContaining({ path: 'a.ts' }), true);
    cleanup();
    expect(render(<PrFiles entry={{ files: [file('a.ts')] }} view="list" />).container.querySelector('.pr-viewed')).toBeNull();
    cleanup();
    const noHandler: FilesLive = { repaint: vi.fn(), retry: vi.fn(), onView: vi.fn() };
    render(<PrFiles entry={{ files: [file('a.ts')] }} view="list" viewed={{}} live={noHandler} />);
    fireEvent.click(el('[data-viewed="0"]'));
    cleanup();
    render(<PrFiles entry={{ files: [file('a.ts')] }} view="list" viewed={{}} />);
    fireEvent.click(el('[data-viewed="0"]'));
  });

  test('a search marks the names, a file found by a pattern whole, and marks the directory in the list', () => {
    const search = prParseSearch('src *.ts');
    const { container } = render(<PrFiles entry={{ files: [file('src/a.ts'), file('docs/b.md')] }} view="list" search={search} />);
    expect(container.querySelectorAll('.pr-file.is-hit')).toHaveLength(1);
    expect(container.querySelector('.pr-file-name mark')?.textContent).toBe('a.ts');
    expect(container.querySelector('.pr-file-dir mark')?.textContent).toBe('src');
    const word = render(<PrFiles entry={{ files: [file('src/a.ts')] }} view="tree" search={prParseSearch('src')} />).container;
    expect(word.querySelector('.pr-folder-name mark')?.textContent).toBe('src');
    expect(render(<PrFiles entry={{ files: [file('a.ts')] }} search={prParseSearch('')} />).container.querySelector('mark')).toBeNull();
  });
});

describe('what the page lacks', () => {
  test('icons the page does not have are drawn as nothing', () => {
    vi.spyOn(pageDeps, 'PICONS').mockReturnValue({});
    render(<PrFiles entry={{ files: [file('a.ts')] }} view="list" />);
    expect(el('.pr-chevron').innerHTML).toBe('');
    expect(el('[data-act="files-expand-all"]').innerHTML).toBe('');
  });

  test('a file with an empty path has an empty name, and a file icon the page gives nothing for is none', () => {
    vi.spyOn(pageDeps, 'fileIconHtml').mockReturnValue(unchecked<string>(undefined));
    render(<PrFiles entry={{ files: [file('')] }} view="list" />);
    expect(el('.pr-file-name').textContent).toBe('');
  });

  test('a file open in a list drawn as markup shows its diff, with nothing to retry it', () => {
    const f = file('a.txt', { patch: '', textDiff: { error: 'HTTP 502' } });
    render(<PrFiles entry={{ files: [f] }} view="list" open={new Set(['a.txt'])} />);
    fireEvent.click(el('[data-act="diff-retry"]'));
    expect(el('[data-diff="0"] .is-error span').textContent).toBe('HTTP 502');
  });
});

describe('a diff GitHub gave no patch for', () => {
  const bare = (path: string, extra: Partial<PrFile> = {}): PrFile => file(path, { patch: '', ...extra });
  const flush = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  test('it is read when the file opens, kept on the file, and painted when it comes', async () => {
    const live = makeLive();
    const f = bare('a.txt');
    let answer!: (value: DiffAnswer) => void;
    live.loadDiff.mockReturnValue(
      new Promise<DiffAnswer>((resolve) => {
        answer = resolve;
      }),
    );
    render(<PrFiles entry={{ files: [f] }} view="list" live={live} />);
    fireEvent.click(el('.pr-file'));
    expect(live.loadDiff).toHaveBeenCalledTimes(1);
    expect(el('[data-diff="0"]').textContent).toContain('Reading the file from GitHub');
    await act(async () => {
      answer({ ok: true, patch: '+text' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(el('[data-diff="0"] pre').textContent).toContain('text');
    fireEvent.click(el('.pr-file'));
    fireEvent.click(el('.pr-file'));
    expect(live.loadDiff).toHaveBeenCalledTimes(1);
  });

  test('an answer that is not ok, with or without a message, is the error, and Retry asks again', async () => {
    const live = makeLive();
    live.loadDiff.mockResolvedValueOnce({ ok: false, error: 'HTTP 404' }).mockResolvedValueOnce(unchecked<DiffAnswer>(null)).mockResolvedValue({ ok: true, binary: true });
    render(<PrFiles entry={{ files: [bare('a.bin')] }} view="list" live={live} />);
    fireEvent.click(el('.pr-file'));
    await flush();
    expect(el('[data-diff="0"] .is-error span').textContent).toBe('HTTP 404');
    fireEvent.click(el('[data-act="diff-retry"]'));
    await flush();
    expect(el('[data-diff="0"] .is-error span').textContent).toBe('The diff could not be read.');
    fireEvent.click(el('[data-act="diff-retry"]'));
    await flush();
    expect(el('[data-diff="0"]').textContent).toContain('A binary file.');
  });

  test('a file that has a patch, or a view with no reader, is not read', () => {
    const live = makeLive();
    render(<PrFiles entry={{ files: [file('a.ts')] }} view="list" live={live} />);
    fireEvent.click(el('.pr-file'));
    expect(live.loadDiff).not.toHaveBeenCalled();
    cleanup();
    const noReader: FilesLive = { repaint: vi.fn(), retry: vi.fn(), onView: vi.fn() };
    render(<PrFiles entry={{ files: [bare('b.txt')] }} view="list" live={noReader} />);
    fireEvent.click(el('.pr-file'));
    expect(el('[data-diff="0"]').textContent).toContain('A binary file, or a diff GitHub does not show.');
  });

  test('a file that is open when the list is drawn is read at once, and once painted the answer is shown', async () => {
    const live = makeLive();
    live.loadDiff.mockResolvedValue({ ok: true, patch: '+now' });
    const f = bare('a.txt');
    render(<PrFiles entry={{ files: [f] }} view="list" open={new Set(['a.txt'])} live={live} />);
    expect(live.loadDiff).toHaveBeenCalledTimes(1);
    await flush();
    expect(el('[data-diff="0"] pre').textContent).toContain('now');
  });

  test('a file open with a failed read is painted again at once; one already read is not read again', () => {
    const live = makeLive();
    const failed = bare('a.txt', { textDiff: { error: 'earlier' } });
    render(<PrFiles entry={{ files: [failed] }} view="list" open={new Set(['a.txt'])} live={live} />);
    expect(live.loadDiff).not.toHaveBeenCalled();
    expect(el('[data-diff="0"] .is-error span').textContent).toBe('earlier');
    cleanup();
    const done = bare('b.txt', { textDiff: { ok: true, patch: '+kept' } });
    render(<PrFiles entry={{ files: [done] }} view="list" open={new Set(['b.txt'])} live={live} />);
    expect(live.loadDiff).not.toHaveBeenCalled();
    expect(el('[data-diff="0"] pre').textContent).toContain('kept');
  });

  test('a file taken away while its diff is read is not painted', async () => {
    const live = makeLive();
    let answer!: (value: DiffAnswer) => void;
    live.loadDiff.mockReturnValue(
      new Promise<DiffAnswer>((resolve) => {
        answer = resolve;
      }),
    );
    const view = render(<PrFiles entry={{ files: [bare('a.txt')] }} view="list" live={live} />);
    fireEvent.click(el('.pr-file'));
    view.unmount();
    await act(async () => {
      answer({ ok: true, patch: '+late' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain('late');
  });
});
