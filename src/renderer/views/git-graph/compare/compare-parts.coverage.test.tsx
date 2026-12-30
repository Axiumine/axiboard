// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the Compare popup and view as React: the popup over the window, the view's head, the table with and
// without its handlers, and the window-less and state-less forms (static markup).
// Run: npx vitest run src/renderer/views/git-graph/compare/compare-parts.coverage.test.tsx
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pageDeps } from '../page-deps';
import { gitGraphDrawComparePopup, gitGraphUndrawComparePopup } from './ComparePopup';
import { CompareTable } from './CompareTable';
import type { TableRow } from './CompareTable';
import { CompareView, gitGraphSetCompareSummary } from './CompareView';
import type { CompareViewState } from './compare';
import { first } from '../../../../../testing/must';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';
import { wireShell } from '../../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
let icon: (name: string, size: number) => string;

beforeEach(() => {
  icon = (name, size) => `<i class="ic" data-name="${name}" data-size="${size}"></i>`;
  pageDeps.gitGraphIcon = (name: unknown, size?: unknown) => icon(String(name), Number(size));
  pageDeps.gitGraphFileStatusGlyph = () => 'M';
  pageDeps.gitGraphDiffStatHtml = () => '<b class="stat">+1</b>';
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('the popup is an overlay and a dialog panel at the end of the body, and a press on the overlay itself asks to close', () => {
  const onBackdrop = vi.fn();
  const { overlay, panel } = gitGraphDrawComparePopup(onBackdrop);
  expect(overlay.id).toBe('gg-cmp-overlay');
  expect(panel.getAttribute('role')).toBe('dialog');
  expect(panel.getAttribute('aria-label')).toBe('Compare commits');
  fireEvent.mouseDown(panel);
  expect(onBackdrop).not.toHaveBeenCalled();
  fireEvent.mouseDown(overlay);
  expect(onBackdrop).toHaveBeenCalledTimes(1);
  gitGraphUndrawComparePopup(overlay);
  expect(document.getElementById('gg-cmp-overlay')).toBeNull();
});

test('a popup with no handler does nothing when the overlay is pressed', () => {
  const { overlay } = gitGraphDrawComparePopup();
  expect(() => {
    fireEvent.mouseDown(overlay);
  }).not.toThrow();
  expect(document.getElementById('gg-cmp-overlay')).not.toBeNull();
  gitGraphUndrawComparePopup(overlay);
});

const COMMITS = [
  { name: '', subject: 'one' },
  { name: '', subject: 'two' },
];

test('the view in a popup has a close button and, when asked, a window button; with no state no view button is on', () => {
  const onClose = vi.fn();
  const onOpenWindow = vi.fn();
  const onView = vi.fn();
  const { container } = render(<CompareView inPopup commits={COMMITS} stepCount={1} hasWindowButton hasCloseButton onClose={onClose} onOpenWindow={onOpenWindow} onView={onView} />);
  expect(container.querySelector('.gg-cmp')?.classList.contains('gg-cmp-in-popup')).toBe(true);
  expect(container.querySelector('.gg-toggle-btn.active')).toBeNull();
  fireEvent.click(screen.getByText('List'));
  expect(onView).toHaveBeenCalledWith('list');
  fireEvent.click(first(container, '#gg-cmp-close'));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(first(container, '#gg-cmp-window'));
  expect(onOpenWindow).toHaveBeenCalledTimes(1);
  expect(container.querySelector('#gg-cmp-window .ic')?.getAttribute('data-name')).toBe('popOut');
  expect(container.querySelector('#gg-cmp-summary')?.textContent).toBe('');
  expect(container.querySelector('.gg-loading')?.textContent).toBe('Comparing 1 step…');
  expect(first(container, '#gg-cmp-diffs').style.getPropertyValue('--gg-cmp-steps')).toBe('1');
});

test('the window button shows a glyph when the page has no icon for it, and several steps are said in the plural', () => {
  icon = () => '';
  const { container } = render(<CompareView inPopup={false} commits={COMMITS} stepCount={3} hasWindowButton hasCloseButton={false} />);
  expect(container.querySelector('.gg-cmp')?.classList.contains('gg-cmp-in-window')).toBe(true);
  expect(container.querySelector('#gg-cmp-window')?.textContent).toBe('⧉');
  expect(container.querySelector('#gg-cmp-close')).toBeNull();
  expect(container.querySelector('.gg-loading')?.textContent).toBe('Comparing 3 steps…');
  fireEvent.click(screen.getByText('Tree'));
  fireEvent.click(first(container, '#gg-cmp-window'));
});

test('with no window button there is none, and with zero steps the diffs area still has one column', () => {
  const { container } = render(<CompareView inPopup commits={COMMITS} stepCount={0} hasWindowButton={false} hasCloseButton />);
  expect(container.querySelector('#gg-cmp-window')).toBeNull();
  expect(first(container, '#gg-cmp-diffs').style.getPropertyValue('--gg-cmp-steps')).toBe('1');
});

test("the active view button and the summary follow the comparison's state", () => {
  const view: CompareViewState = { stepFiles: null, error: null, selectedPath: null, fileView: 'list', collapsed: new Set() };
  const { container } = render(<CompareView inPopup commits={COMMITS} stepCount={1} hasWindowButton={false} hasCloseButton view={view} />);
  expect(container.querySelector('.gg-toggle-btn.active')?.textContent).toBe('List');
  act(() => {
    gitGraphSetCompareSummary(view, '3 files changed');
  });
  expect(container.querySelector('#gg-cmp-summary')?.textContent).toBe('3 files changed');
  act(() => {
    gitGraphSetCompareSummary(view, null);
  });
  expect(container.querySelector('#gg-cmp-summary')?.textContent).toBe('');
});

const FILE = { path: 'src/a.ts', status: 'modified' };
const ROWS: TableRow[] = [
  { key: 'f:src', kind: 'folder', depth: 0, name: 'src', count: 2, collapsed: false, colSpan: 3 },
  { key: 'f:lib', kind: 'folder', depth: 0, name: 'lib', count: 0, collapsed: true, colSpan: 3 },
  { key: 'src/a.ts', kind: 'file', depth: 1, name: 'a.ts', path: 'src/a.ts', title: 'src/a.ts', selected: true, cells: [FILE, null] },
  { key: 'src/b.ts', kind: 'file', depth: 0, name: 'b.ts', path: 'src/b.ts', title: 'src/b.ts', list: true, dir: 'src/', base: 'b.ts' },
];
const STEPS = [
  { title: 'A to B', label: 'A → B' },
  { title: 'B to C', label: 'B → C' },
];

test('the table draws folders, files, the cells of each step, and the unchanged ones as a dot', () => {
  const { container } = render(<CompareTable steps={STEPS} rows={ROWS} />);
  expect([...container.querySelectorAll('th.gg-cmp-step')].map((th) => th.textContent)).toEqual(['A → B', 'B → C']);
  expect([...container.querySelectorAll('.gg-cmp-folder .gg-tree-folder-count')].map((count) => count.textContent)).toEqual(['2', '']);
  expect(container.querySelectorAll('.gg-cmp-folder .ic').item(0).getAttribute('data-name')).toBe('chevronDown');
  expect(container.querySelectorAll('.gg-cmp-folder .ic').item(2).getAttribute('data-name')).toBe('chevronRight');
  const rows = container.querySelectorAll('tr.gg-cmp-row');
  expect(rows.item(0).classList.contains('gg-cmp-row-selected')).toBe(true);
  expect(rows.item(0).querySelector('.gg-file-status')?.textContent).toBe('M');
  expect(rows.item(0).querySelector('.gg-cmp-cell-none')?.getAttribute('title')).toBe('No change in this step');
  expect(rows.item(1).querySelector('.gg-cmp-dir')?.textContent).toBe('src/');
  expect(rows.item(1).querySelectorAll('.gg-cmp-cell')).toHaveLength(0);
});

test('a status with no name is drawn as modified, and pressing a row or a folder tells which', () => {
  const onFolder = vi.fn();
  const onRow = vi.fn();
  const plain = { path: 'x', status: '' };
  const { container } = render(<CompareTable steps={STEPS} rows={[...ROWS, { key: 'x', kind: 'file', depth: 0, name: 'x', path: 'x', cells: [plain] }]} onFolder={onFolder} onRow={onRow} />);
  expect(container.querySelectorAll('.gg-file-status-modified').length).toBeGreaterThan(0);
  fireEvent.click(first(container, 'tr.gg-cmp-folder'));
  expect(onFolder).toHaveBeenCalledWith('f:src');
  fireEvent.click(first(container, 'tr.gg-cmp-row'));
  expect(onRow).toHaveBeenCalledWith('src/a.ts');
  fireEvent.click(container.querySelectorAll('tr.gg-cmp-row').item(1));
  expect(onRow).toHaveBeenLastCalledWith('src/b.ts');
});
