// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <PrDetail>, the Files changed and Commits tabs: what their handlers ask of detail.tsx (Viewed boxes,
// the diffs GitHub gave no patch for, Retry, the layout buttons, a commit's files).
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PR_FILE_VIEW_KEY } from './tab';
import { COMMITS_ENTRY, HEAD_OID, all, clickOn, listPr, one, openDetail, optionsOf, editsOf, settle } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';

let open: Opened | null = null;
afterEach(() => {
  open?.cleanup();
  open = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

const KEY = `7@${HEAD_OID}`;
const PATCH = '@@ -1 +1,2 @@\n a\n+b';
/** A fresh list each time: the view keeps the diff it reads on the file. */
const files = (): Record<string, unknown>[] =>
  [
    { path: 'src/a.js', status: 'MODIFIED', insertions: 1, deletions: 0, patch: PATCH },
    { path: 'src/new.js', oldPath: 'src/old.js', status: 'RENAMED', insertions: 2, deletions: 1 },
    { path: 'src/plain.js', status: 'MODIFIED', insertions: 1, deletions: 1 },
  ].map((file) => ({ ...file }));
const DIFF = { ok: true, patch: '@@ -1 +1 @@\n-a\n+b' };

const filesOpen = (extra: Record<string, unknown> = {}): Opened =>
  openDetail({
    tab: 'files',
    files: { [KEY]: { files: files(), truncated: false } },
    api: { getPullRequestFileDiff: DIFF, ...extra },
  });

describe('Files changed', () => {
  test('without what was read it says so, asks for the files, and shows them', async () => {
    open = openDetail({ tab: 'files', api: { getPullRequestFiles: () => Promise.resolve({ ok: true, files: files(), truncated: false }) } });
    expect(document.querySelector('.pr-files-empty')?.textContent).toContain('Reading the changed files');
    await settle();
    expect(open.api.getPullRequestFiles).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { number: 7 });
    expect(all('.pr-file').map((file) => file.getAttribute('data-file'))).toEqual(['0', '1', '2']);
  });

  test('a Viewed box marks the file viewed at once, closes its diff, and asks GitHub', async () => {
    open = filesOpen();
    await clickOn(one('.pr-file[data-file="0"]'));
    expect(open.data.openFiles.get(KEY)?.has('src/a.js')).toBe(true);
    await clickOn(one('input[data-viewed="0"]'));
    expect(editsOf(open)).toEqual([{ kind: 'viewed', pullRequestId: 'PR_7', path: 'src/a.js' }]);
    expect(open.data.openFiles.get(KEY)?.has('src/a.js')).toBe(false);
    expect(open.d.viewed?.map).toEqual({ 'src/a.js': 'VIEWED' });
    await clickOn(one('input[data-viewed="0"]'));
    expect(editsOf(open).at(-1)).toEqual({ kind: 'unviewed', pullRequestId: 'PR_7', path: 'src/a.js' });
  });

  test('without a pull request id, or with a viewed list that failed, there are no Viewed boxes', () => {
    open = openDetail({ tab: 'files', pr: listPr({ id: undefined }), files: { [KEY]: { files: files() } } });
    expect(document.querySelector('input[data-viewed]')).toBeNull();
    open.cleanup();
    open = openDetail({ tab: 'files', files: { [KEY]: { files: files() } }, viewed: { error: 'HTTP 500', loadedAt: Date.now() } });
    expect(document.querySelector('input[data-viewed]')).toBeNull();
  });

  test('a file with no patch reads its diff when opened, as it was (renamed or not)', async () => {
    open = filesOpen();
    await clickOn(one('.pr-file[data-file="1"]'));
    await clickOn(one('.pr-file[data-file="2"]'));
    await settle();
    expect(optionsOf(open.api.getPullRequestFileDiff)).toEqual([
      { number: 7, path: 'src/new.js', oldPath: 'src/old.js', status: 'RENAMED' },
      { number: 7, path: 'src/plain.js', oldPath: null, status: 'MODIFIED' },
    ]);
    expect(document.querySelector('[data-diff="1"] .pr-patch, [data-diff="1"] .git-diff')).not.toBeNull();
  });

  test('Retry reads the files again', async () => {
    open = openDetail({ tab: 'files', files: { [KEY]: { error: 'HTTP 502' } }, api: { getPullRequestFiles: () => Promise.resolve({ ok: true, files: files() }) } });
    expect(document.querySelector('.pr-files-empty.is-error span')?.textContent).toBe('HTTP 502');
    await clickOn(one('[data-act="files-retry"]'));
    await settle();
    expect(open.api.getPullRequestFiles).toHaveBeenCalledTimes(1);
    expect(all('.pr-file')).toHaveLength(3);
  });

  test('the layout buttons keep one choice for every pull request; a folder closes and opens', async () => {
    open = filesOpen();
    await clickOn(one('[data-act="files-view"][data-view="list"]'));
    expect(localStorage.getItem(PR_FILE_VIEW_KEY)).toBe('list');
    await clickOn(one('[data-act="files-view"][data-view="tree"]'));
    expect(localStorage.getItem(PR_FILE_VIEW_KEY)).toBe('tree');
    expect(one('.pr-folder').getAttribute('aria-expanded')).toBe('true');
    await clickOn(one('.pr-folder'));
    expect(one('.pr-folder').getAttribute('aria-expanded')).toBe('false');
    expect(open.data.closedFolders.get(KEY)?.size).toBe(1);
  });
});

describe('Commits', () => {
  const entry = { ...COMMITS_ENTRY, loadedAt: Date.now() };
  const commitFiles = () => Promise.resolve({ ok: true, files: files(), truncated: false });
  const OID = '2'.repeat(40);

  const commitsOpen = (extra: Record<string, unknown> = {}): Opened =>
    openDetail({
      tab: 'commits',
      commits: entry,
      api: { getPullRequestCommitFiles: commitFiles, getPullRequestFileDiff: DIFF, ...extra },
    });

  test('a commit opens with its files, closes, and opens again without reading them again', async () => {
    open = commitsOpen();
    await clickOn(one('[data-act="commit-toggle"]'));
    await settle();
    expect(open.d.openCommits.has(OID)).toBe(true);
    expect(open.api.getPullRequestCommitFiles).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { sha: OID });
    expect(all('.pr-commit-files .pr-file')).toHaveLength(3);
    await clickOn(one('[data-act="commit-toggle"]'));
    expect(open.d.openCommits.has(OID)).toBe(false);
    await clickOn(one('[data-act="commit-toggle"]'));
    expect(open.api.getPullRequestCommitFiles).toHaveBeenCalledTimes(1);
    expect(all('.pr-commit-files .pr-file')).toHaveLength(3);
  });

  test('the hash is copied and the commit opened on GitHub', async () => {
    open = commitsOpen();
    await clickOn(one('[data-act="copy-sha"]'));
    expect(open.api.writeClipboard).toHaveBeenCalledWith(OID);
    await clickOn(one('[data-act="commit-web"]'));
    expect(open.api.openExternal).toHaveBeenCalledWith('https://github.com/acme/widgets/commit/2');
  });

  test("a commit's files read the diff of a file with no patch, with the commit", async () => {
    open = commitsOpen();
    await clickOn(one('[data-act="commit-toggle"]'));
    await settle();
    await clickOn(one('.pr-commit-files .pr-file[data-file="2"]'));
    await settle();
    expect(optionsOf(open.api.getPullRequestFileDiff)).toEqual([{ sha: OID, path: 'src/plain.js', oldPath: null, status: 'MODIFIED' }]);
    await clickOn(one('.pr-commit-files .pr-file[data-file="1"]'));
    await settle();
    expect(optionsOf(open.api.getPullRequestFileDiff).at(-1)).toEqual({ sha: OID, path: 'src/new.js', oldPath: 'src/old.js', status: 'RENAMED' });
  });

  test("the layout buttons and the folders of a commit's files work", async () => {
    open = commitsOpen();
    await clickOn(one('[data-act="commit-toggle"]'));
    await settle();
    await clickOn(one('.pr-commit-files [data-act="files-view"][data-view="list"]'));
    expect(localStorage.getItem(PR_FILE_VIEW_KEY)).toBe('list');
    await clickOn(one('.pr-commit-files [data-act="files-view"][data-view="tree"]'));
    await clickOn(one('.pr-commit-files .pr-folder'));
    expect(one('.pr-commit-files .pr-folder').getAttribute('aria-expanded')).toBe('false');
    expect(open.d.commitFolders.get(OID)?.size).toBe(1);
  });

  test('files that could not be read say so, and Retry reads them again', async () => {
    open = commitsOpen();
    open.api.getPullRequestCommitFiles.mockResolvedValueOnce({ ok: false, error: 'HTTP 502' });
    await clickOn(one('[data-act="commit-toggle"]'));
    await settle();
    expect(document.querySelector('.pr-commit-files .is-error span')?.textContent).toBe('HTTP 502');
    await clickOn(one('.pr-commit-files [data-act="files-retry"]'));
    await settle();
    expect(open.api.getPullRequestCommitFiles).toHaveBeenCalledTimes(2);
    expect(all('.pr-commit-files .pr-file')).toHaveLength(3);
  });

  test('commits that could not be read say so, and Retry reads them again', async () => {
    open = openDetail({ tab: 'commits', commits: { error: 'HTTP 502', loadedAt: Date.now() }, api: { getPullRequestCommits: { ok: true, commits: COMMITS_ENTRY.list, totalCount: 2 } } });
    await clickOn(one('[data-act="tab-retry"]'));
    await settle();
    expect(open.api.getPullRequestCommits).toHaveBeenCalledTimes(1);
    expect(all('[data-act="commit-toggle"]')).toHaveLength(2);
  });
});
