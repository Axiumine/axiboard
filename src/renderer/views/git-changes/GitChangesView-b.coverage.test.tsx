// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab (GitChangesView.tsx), second part: the diff pane of the selected file, its states, picking lines in the
// gutter, the buttons that stage a part or the whole file, and the edit mode in the pane.
// Run: npx vitest run src/renderer/views/git-changes/GitChangesView-b.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import { diffMenuItems } from './diff-menu';
import { renderProjectGitTab } from './GitChangesView';
import { storeFor, tabState } from './changes-store';
import { gitEditSessions } from './edit-mode';
import { pageDeps } from './page-deps';
import type { GitChange, GitRepo, Item } from './changes-model';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const DIFF = ['diff --git a/f.ts b/f.ts', '--- a/f.ts', '+++ b/f.ts', '@@ -1,3 +1,3 @@', ' one', '-two', '+TWO', ' three', '@@ -10,2 +10,4 @@', ' ten', '+eleven', '+twelve', '\\ No newline at end of file', ''].join('\n');
const original = { ...pageDeps };
const showContextMenu = vi.fn<(...asked: unknown[]) => void>();
let n = 0;
let calls: unknown[][];

/** A change whose two status letters (index, then working tree) are `codes`. */
const change = (path: string, status: string, codes: string, extra: Partial<GitChange> = {}): GitChange => ({ path, status, indexStatus: codes.charAt(0), worktreeStatus: codes.charAt(1), ...extra });
const repoOf = (changes: GitChange[]): GitRepo => ({ path: '/work/shop', git: true, branch: 'main', ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes });
const FILE = change('f.ts', 'modified', ' M');

interface Options {
  diff?: Record<string, unknown> | (() => Promise<unknown>);
  api?: Record<string, unknown>;
  changes?: GitChange[];
}

async function mount({ diff = { ok: true, diff: DIFF, diffId: 'd1' }, api = {}, changes = [FILE] }: Options = {}) {
  calls = [];
  const method =
    (name: string, answer: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return Promise.resolve(answer);
    };
  Object.assign(window, {
    api: {
      getProjectGitInfo: method('info', { ok: true, repositories: [repoOf(changes)] }),
      getProjectGitDiff: typeof diff === 'function' ? diff : method('diff', diff),
      stageProjectGitFiles: method('stage', { ok: true }),
      stageProjectGitLines: method('lines', { ok: true }),
      discardProjectGitFiles: method('discard', { ok: true }),
      ...api,
    },
  });
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: `gcv-b-${++n}` };
  renderProjectGitTab(project, body);
  await tick();
  return { body, project, state: tabState(project.id), store: storeFor(project, body) };
}

const one = (body: HTMLElement, selector: string): HTMLElement => unchecked<HTMLElement>(body.querySelector(selector));
const all = (body: HTMLElement, selector: string): HTMLElement[] => [...body.querySelectorAll<HTMLElement>(selector)];
const gutter = (body: HTMLElement, index: number): HTMLElement => one(body, `.git-dl[data-index="${index}"] .git-dl-gutter`);
const line = (body: HTMLElement, index: number): HTMLElement => one(body, `.git-dl[data-index="${index}"]`);
const pickedLines = (body: HTMLElement): number[] => all(body, '.git-dl.picked').map((row) => Number(row.dataset.index));
const parsed = DiffModel.parseUnifiedDiff(DIFF);
const CHANGED = DiffModel.changedLineIndices(parsed);
const FIRST = unchecked<number>(CHANGED.at(0));

beforeEach(() => {
  localStorage.clear();
  showContextMenu.mockClear();
  Object.assign(pageDeps, {
    showContextMenu,
    fileIconHtml: () => '<i class="fi"></i>',
    gitGraphRefreshAfterCommit: vi.fn(),
    knIsAttached: () => false,
    gitChangesConfirm: () => Promise.resolve(true),
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  gitEditSessions.clear();
  document.body.replaceChildren();
  delete unchecked<{ createUnifiedMergeViewer?: unknown }>(window).createUnifiedMergeViewer;
});

test('a change listed on no side leaves the pane asking for a file', async () => {
  const { body } = await mount({ changes: [change('quiet.ts', 'modified', '  ')] });
  expect(one(body, '.git-diff-empty').textContent).toBe('Select a changed file to view its diff.');
});

test('the pane says it is loading, then shows what could not be read', async () => {
  const waiting = await mount({ diff: () => new Promise(() => undefined) });
  expect(one(waiting.body, '.git-diff-empty').textContent).toBe('Loading diff…');
  waiting.store.staleNote = 'The file changed meanwhile';
  waiting.store.emit();
  expect(one(waiting.body, '.git-diff-note.is-warning').textContent).toBe('The file changed meanwhile');
  const failed = await mount({ diff: { ok: false, error: 'bad object' } });
  expect(one(failed.body, '.git-diff-empty').textContent).toBe('bad object');
  failed.store.staleNote = 'warned';
  failed.store.emit();
  expect(one(failed.body, '.git-diff-note.is-warning').textContent).toBe('warned');
});

test('a diff with no text, and a binary or too long one, are shown as they are, said in words', async () => {
  const empty = await mount({ diff: { ok: true, diff: '', diffId: 'e' } });
  expect(one(empty.body, '.git-diff-empty').textContent).toBe('No textual diff is available.');
  const binary = await mount({ diff: { ok: true, diff: 'diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n', diffId: 'b' } });
  expect(one(binary.body, '.git-diff-note').textContent).toBe('Binary file');
  expect(binary.body.querySelector('pre.git-diff')).not.toBeNull();
  expect(binary.body.querySelector('.git-hunks')).toBeNull();
  const long = await mount({ diff: { ok: true, diff: DIFF, diffId: 'l', truncated: true } });
  expect(one(long.body, '.git-diff-note').textContent).toBe('Too long to stage in parts');
  expect(long.body.querySelector('.git-pick-act')).toBeNull();
  const newFile = await mount({ diff: { ok: true, diff: `diff --git a/f.ts b/f.ts\nnew file mode 100644\n${DIFF.split('\n').slice(1).join('\n')}`, diffId: 'n', truncated: true } });
  expect(one(newFile.body, '.git-diff-note').textContent).toBe('New file · too long to stage in parts');
});

test('the hunks show their lines, with the end-of-file note apart', async () => {
  const { body } = await mount();
  expect(all(body, '.git-hunk')).toHaveLength(2);
  expect(all(body, '.git-hunk-range').map((range) => range.textContent)).toEqual(['@@ -1,3 +1,3 @@', '@@ -10,2 +10,4 @@']);
  expect(one(body, '.git-dl.eof .git-dl-text').textContent).toBe('No newline at end of file');
  expect(line(body, FIRST).classList.contains('remove')).toBe(true);
  expect(one(body, '.git-dl.context .git-dl-text').textContent).toBe('one');
  expect(all(body, '.git-dl-sign').map((sign) => sign.textContent)).toContain('−');
});

test('a click in the gutter picks a line, again unpicks it, and the button says how many are picked', async () => {
  const { body } = await mount();
  const [first, second, third] = unchecked<[number, number, number]>(CHANGED);
  expect(unchecked<HTMLButtonElement>(one(body, '.git-pick-act')).disabled).toBe(true);
  expect(one(body, '.git-pick-act').textContent).toBe('Stage Selected Lines');
  expect(one(body, '.git-pick-clear').hidden).toBe(true);
  fireEvent.mouseDown(gutter(body, first));
  fireEvent.mouseUp(document);
  expect(pickedLines(body)).toEqual([first]);
  expect(one(body, '.git-pick-act').textContent).toBe('Stage 1 Selected Line');
  fireEvent.mouseDown(gutter(body, third));
  fireEvent.mouseUp(document);
  expect(one(body, '.git-pick-act').textContent).toBe('Stage 2 Selected Lines');
  fireEvent.mouseDown(gutter(body, first));
  fireEvent.mouseUp(document);
  expect(pickedLines(body)).toEqual([third]);
  expect(second).toBeDefined();
});

test('a click that is not the main button, or not in a gutter, picks nothing', async () => {
  const { body } = await mount();
  fireEvent.mouseDown(gutter(body, FIRST), { button: 2 });
  fireEvent.mouseDown(one(body, '.git-dl.context .git-dl-gutter'));
  fireEvent.mouseDown(one(body, '.git-diff-title'));
  fireEvent.mouseDown(unchecked<HTMLElement>(line(body, FIRST).querySelector('.git-dl-text')));
  expect(pickedLines(body)).toEqual([]);
});

test('shift and click picks the lines between, once a line was picked in this diff', async () => {
  const { body } = await mount();
  const [first, , third] = unchecked<[number, number, number]>(CHANGED);
  fireEvent.mouseDown(gutter(body, third), { shiftKey: true });
  fireEvent.mouseUp(document);
  expect(pickedLines(body)).toEqual([third]);
  fireEvent.mouseDown(gutter(body, first), { shiftKey: true });
  fireEvent.mouseUp(document);
  expect(pickedLines(body)).toEqual(CHANGED.slice(0, 3));
});

test('dragging across the gutter picks the lines it crosses, and dragging from a picked line unpicks them', async () => {
  const { body, store } = await mount();
  const [first, second, third] = unchecked<[number, number, number]>(CHANGED);
  fireEvent.mouseOver(line(body, second));
  expect(pickedLines(body)).toEqual([]);
  fireEvent.mouseDown(gutter(body, first));
  expect(store.drag).toMatchObject({ anchor: first, on: true });
  fireEvent.mouseOver(one(body, '.git-diff-title'));
  expect(pickedLines(body)).toEqual([first]);
  fireEvent.mouseOver(line(body, third));
  expect(pickedLines(body)).toEqual(CHANGED.slice(0, 3));
  fireEvent.mouseUp(document);
  expect(store.drag).toBeNull();
  fireEvent.mouseOver(line(body, first));
  expect(pickedLines(body)).toEqual(CHANGED.slice(0, 3));
  fireEvent.mouseDown(gutter(body, third));
  expect(store.drag).toMatchObject({ on: false });
  fireEvent.mouseOver(line(body, first));
  expect(pickedLines(body)).toEqual([]);
  fireEvent.mouseUp(document);
});

test('Clear drops the picked lines, and the stage button sends them', async () => {
  const { body } = await mount();
  const [first, second] = unchecked<[number, number]>(CHANGED);
  fireEvent.mouseDown(gutter(body, first));
  fireEvent.mouseUp(document);
  fireEvent.mouseDown(gutter(body, second));
  fireEvent.mouseUp(document);
  fireEvent.click(one(body, '.git-pick-act'));
  await tick();
  expect(calls.find((call) => call[0] === 'lines')?.slice(3)).toEqual(['f.ts', 'unstaged', 'd1', [first, second]]);
  fireEvent.mouseDown(gutter(body, first));
  fireEvent.mouseUp(document);
  fireEvent.click(one(body, '.git-pick-clear'));
  expect(pickedLines(body)).toEqual([]);
});

test('a hunk is staged from its own button, and the whole file from the button of the heading', async () => {
  const { body } = await mount();
  fireEvent.click(unchecked<HTMLElement>(all(body, '.git-hunk-act').at(1)));
  await tick();
  expect(calls.find((call) => call[0] === 'lines')?.[6]).toEqual(DiffModel.changedLineIndices(parsed, 1));
  expect(one(body, '.git-file-act').textContent).toBe('Stage File');
  fireEvent.click(one(body, '.git-file-act'));
  await tick();
  expect(calls.find((call) => call[0] === 'stage')?.slice(3)).toEqual([['f.ts'], true]);
});

test('on the staged side the buttons unstage, and a conflicted file is marked as resolved', async () => {
  const staged = await mount({ changes: [change('f.ts', 'modified', 'M ', { oldPath: 'g.ts' })] });
  expect(one(staged.body, '.git-file-act').textContent).toBe('Unstage File');
  expect(one(staged.body, '.git-diff-file').textContent).toBe('g.ts → f.ts');
  expect(one(staged.body, '.git-diff-side').textContent).toBe('Staged');
  expect(one(staged.body, '.git-hunk-act').textContent).toBe('Unstage Hunk');
  fireEvent.click(one(staged.body, '.git-file-act'));
  await tick();
  expect(calls.find((call) => call[0] === 'stage')?.[4]).toBe(false);
  const conflicted = await mount({ changes: [change('f.ts', 'conflicted', 'UU')] });
  expect(one(conflicted.body, '.git-file-act').textContent).toBe('Mark as Resolved');
  expect(one(conflicted.body, '.git-diff-side').textContent).toBe('Merge conflict');
});

test('without staging in the API the pane has no buttons and no picking', async () => {
  const { body } = await mount({ api: { stageProjectGitFiles: undefined } });
  expect(body.querySelector('.git-diff-actions')).toBeNull();
  fireEvent.mouseDown(gutter(body, FIRST));
  expect(pickedLines(body)).toEqual([]);
  // The lines can still be commented, which changes nothing in git.
  expect(fireEvent.contextMenu(line(body, FIRST))).toBe(false);
  expect(showContextMenu.mock.calls).toEqual([[[expect.objectContaining({ label: 'Comment on Line' })], expect.anything()]]);
});

test('the right-click menu of the pane shows for a line and stays shut over the heading', async () => {
  const { body } = await mount();
  expect(fireEvent.contextMenu(line(body, FIRST), { clientX: 5, clientY: 6 })).toBe(false);
  expect(showContextMenu).toHaveBeenCalledTimes(1);
  expect(callsOf(showContextMenu)[0]?.[1]).toEqual({ x: 5, y: 6 });
  expect(fireEvent.contextMenu(one(body, '.git-diff-title'))).toBe(true);
  expect(showContextMenu).toHaveBeenCalledTimes(1);
});

test('a hunk with no changed line has no entry in the menu', () => {
  const quiet = DiffModel.parseUnifiedDiff('diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n a\n b\n');
  const pane = document.createElement('div');
  const hunk = document.createElement('div');
  hunk.className = 'git-hunk';
  hunk.dataset.hunk = '0';
  pane.appendChild(hunk);
  const store = storeFor({ id: 'gcv-b-quiet' }, pane);
  const item: Item = { side: 'unstaged', change: FILE };
  expect(diffMenuItems({ store, repo: repoOf([FILE]), item, cached: { parsed: quiet }, picked: new Set() }, pane, hunk)).toEqual([]);
});

test('the Edit button opens the file in the pane, Save follows what is typed, and Exit leaves it', async () => {
  const text = { value: 'file text' };
  const viewer = { options: null as null | { onDocChange(): void } };
  Object.assign(window, {
    createUnifiedMergeViewer: (...args: [HTMLElement, string, string, { onDocChange(): void }]) => {
      viewer.options = args[3];
      return { state: { doc: { toString: () => text.value } }, destroy() {}, requestMeasure() {}, focus() {} };
    },
  });
  const save = vi.fn(() => Promise.resolve({ ok: true, version: 'v2' }));
  const { body } = await mount({
    api: {
      readProjectGitEditFile: () => Promise.resolve({ ok: true, version: 'v1', base: 'base', content: 'file text' }),
      saveProjectGitEditFile: save,
    },
  });
  fireEvent.click(one(body, '.git-edit-act'));
  await tick();
  expect(one(body, '.git-diff-side').textContent).toBe('Editing');
  expect(one(body, '.git-diff-side').className).toContain('editing');
  expect(one(body, '.git-file-row').classList.contains('is-editing')).toBe(true);
  expect(one(body, '.git-file-editing').title).toBe('In edit mode');
  expect(one(body, '.git-edit-slot .git-edit-editor')).not.toBeNull();
  const saveButton = unchecked<HTMLButtonElement>(one(body, '.git-edit-save'));
  expect(saveButton.disabled).toBe(true);
  expect(saveButton.textContent).toBe('Save');
  text.value = 'changed';
  unchecked<{ onDocChange(): void }>(viewer.options).onDocChange();
  await tick();
  expect(unchecked<HTMLButtonElement>(one(body, '.git-edit-save')).disabled).toBe(false);
  fireEvent.click(one(body, '.git-edit-save'));
  await tick();
  expect(save).toHaveBeenCalled();
  fireEvent.click(one(body, '.git-edit-exit'));
  await tick();
  expect(body.querySelector('.git-edit-slot')).toBeNull();
  expect(one(body, '.git-diff-side').textContent).toBe('Unstaged');
});

test('Save says it is saving while the file is written', async () => {
  const text = { value: 'file text' };
  const viewer = { options: null as null | { onDocChange(): void } };
  Object.assign(window, {
    createUnifiedMergeViewer: (...args: [HTMLElement, string, string, { onDocChange(): void }]) => {
      viewer.options = args[3];
      return { state: { doc: { toString: () => text.value } }, destroy() {}, requestMeasure() {}, focus() {} };
    },
  });
  const gate: { release: (value: unknown) => void } = { release: () => undefined };
  const { body } = await mount({
    api: {
      readProjectGitEditFile: () => Promise.resolve({ ok: true, version: 'v1', base: 'base', content: 'file text' }),
      saveProjectGitEditFile: () =>
        new Promise((resolve) => {
          gate.release = resolve;
        }),
    },
  });
  fireEvent.click(one(body, '.git-edit-act'));
  await tick();
  text.value = 'changed';
  unchecked<{ onDocChange(): void }>(viewer.options).onDocChange();
  await tick();
  fireEvent.click(one(body, '.git-edit-save'));
  await tick();
  expect(one(body, '.git-edit-save').textContent).toBe('Saving…');
  gate.release({ ok: true, version: 'v2' });
  await tick();
  expect(one(body, '.git-edit-save').textContent).toBe('Save');
});

test('the Edit button is there only when the file can be edited', async () => {
  const { body } = await mount();
  expect(body.querySelector('.git-edit-act')).toBeNull();
});
