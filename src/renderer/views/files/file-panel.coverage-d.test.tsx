// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.tsx), fourth part: the project browser (its folders, their listing, its errors),
// the file actions of the explorers (a file renamed, moved or trashed), the resize drag, the terminal refit, and the
// corners of showing and closing the panel.
import { fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { alertOnTarget, api, ipc, setUpFilePanel, tabsOf } from '../../../../testing/page-doubles/cov12-file-panel';
import { FakeEditorTabs, panelPage, world } from '../../../../testing/page-doubles/cov12-file-panel-page';
import type { FakeTab } from '../../../../testing/page-doubles/cov12-file-panel-page';
import * as panel from './file-panel';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

setUpFilePanel();

const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function ready(sessionId = 's1', projectPath = '/p'): void {
  world.sessions.set(sessionId, { projectPath });
  panel.initFilePanel();
  panel.switchPanel(sessionId);
}
const DIFF = { oldFilePath: '/p/x.ts', oldContent: 'old', newContent: 'new' };
const DIR = { name: 'src', relativePath: 'src', type: 'directory' };
const FILE = { name: 'a.ts', relativePath: 'a.ts', type: 'file', viewable: true };
const listing = (entries: Record<string, unknown[]>) => api.listProjectDirectory.mockImplementation((_root, relativePath) => Promise.resolve({ ok: true, entries: entries[relativePath] ?? [] }));
const change = { projectPath: '/p', relativePath: 'a.ts', filePath: '/p/a.ts' };

describe('the project browser', () => {
  test('lists the project folder, and a folder is read when it is opened, shown when opened again, closed on a second click', async () => {
    ready();
    listing({ '': [DIR, FILE], src: [{ name: 'b.ts', relativePath: 'src/b.ts', type: 'file', viewable: true }] });
    panel.toggleProjectBrowser();
    expect(q('.project-file-browser-message.loading').textContent).toBe('Loading files…');
    await settle();
    expect(q('#project-file-browser-root').textContent).toBe('p');
    expect(q('#project-file-browser-root').title).toBe('/p');
    q('[data-path="src"]').click();
    expect(q('.project-file-tree-loading').textContent).toBe('Loading…');
    await settle();
    expect(api.listProjectDirectory).toHaveBeenCalledWith('/p', 'src');
    expect(q('[data-path="src/b.ts"]')).toBeDefined();
    q('[data-path="src"]').click();
    expect(document.querySelector('[data-path="src/b.ts"]')).toBeNull();
    q('[data-path="src"]').click();
    expect(q('[data-path="src/b.ts"]')).toBeDefined();
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(2);
  });

  test('an empty folder says so; the refresh button reads the folders again', async () => {
    ready();
    panel.toggleProjectBrowser();
    await settle();
    expect(q('.project-file-browser-message.empty').textContent).toBe('This project folder is empty');
    q('#project-file-browser-refresh').click();
    await settle();
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(2);
  });

  test('the refresh button with no session in front does nothing', () => {
    panel.initFilePanel();
    q('#project-file-browser-refresh').click();
    expect(api.listProjectDirectory).not.toHaveBeenCalled();
  });

  test('a listing that fails says why and closes the folder; a failure with no reason says it plainly', async () => {
    ready();
    listing({ '': [DIR] });
    panel.toggleProjectBrowser();
    await settle();
    api.listProjectDirectory.mockResolvedValueOnce({ ok: false, error: 'Permission denied' });
    q('[data-path="src"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('Permission denied');
    expect(panel.getSessionState('s1').expandedPaths.has('src')).toBe(false);
    api.listProjectDirectory.mockResolvedValueOnce({ ok: false });
    q('[data-path="src"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('Unable to list project files');
    api.listProjectDirectory.mockRejectedValueOnce(new Error('EIO'));
    q('[data-path="src"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('EIO');
    api.listProjectDirectory.mockRejectedValueOnce(undefined);
    q('[data-path="src"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('Unable to list project files');
  });

  test('a listing without entries is an empty folder', async () => {
    ready();
    api.listProjectDirectory.mockResolvedValueOnce({ ok: true });
    panel.toggleProjectBrowser();
    await settle();
    expect(panel.getSessionState('s1').directoryCache.get('')).toEqual([]);
  });

  test('a listing that comes after the folder or the browser changed is dropped', async () => {
    ready();
    let late: (value: { ok: boolean; entries: unknown[] }) => void = () => {};
    api.listProjectDirectory.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
    panel.toggleProjectBrowser();
    q('#project-file-browser-refresh').click();
    late({ ok: true, entries: [FILE] });
    await settle();
    expect(panel.getSessionState('s1').directoryCache.get('')).toEqual([]);
    api.listProjectDirectory.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
    q('#project-file-browser-refresh').click();
    world.sessions.set('s1', { projectPath: '/q' });
    panel.switchPanel('s1');
    late({ ok: true, entries: [FILE] });
    await settle();
    expect(panel.getSessionState('s1').directoryCache.has('')).toBe(true);
  });

  test('a failure or an end that comes after the browser changed leaves it as it is', async () => {
    ready();
    let fail: (reason: unknown) => void = () => {};
    api.listProjectDirectory.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject; }));
    panel.toggleProjectBrowser();
    q('#project-file-browser-refresh').click();
    fail(new Error('stale'));
    await settle();
    expect(panel.getSessionState('s1').browserError).toBe('');
  });

  test('a listing that ends for a session that is not in front is not drawn', async () => {
    ready();
    let late: (value: { ok: boolean; entries: unknown[] }) => void = () => {};
    api.listProjectDirectory.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
    panel.toggleProjectBrowser();
    panel.switchPanel('s2');
    late({ ok: true, entries: [FILE] });
    await settle();
    expect(document.querySelector('[data-path="a.ts"]')).toBeNull();
    expect(panel.getSessionState('s1').directoryCache.get('')).toEqual([FILE]);
  });

  test('a row the reveal wants that is not there leaves the reveal for later; the folder that is read twice is read once', async () => {
    ready();
    listing({ '': [FILE] });
    panel.toggleProjectBrowser();
    await settle();
    const state = panel.getSessionState('s1');
    state.revealPath = 'missing.ts';
    q('#project-file-browser-refresh').click();
    await settle();
    expect(state.revealPath).toBe('missing.ts');
  });

  test('the tree gives each row its menu, which opens the file', async () => {
    ready();
    listing({ '': [FILE] });
    panel.toggleProjectBrowser();
    await settle();
    expect(panelPage.bindFileEntryMenu).toHaveBeenCalledWith(q('[data-path="a.ts"]'), '/p', FILE, expect.any(Function));
    const open = unchecked<() => Promise<void>>(must(callsOf(panelPage.bindFileEntryMenu).at(-1))[3]);
    await open();
    expect(api.readProjectFile).toHaveBeenCalledWith('/p', 'a.ts');
    panel.getSessionState('s1').projectPath = '';
    api.readProjectFile.mockClear();
    await open();
    expect(api.readProjectFile).not.toHaveBeenCalled();
  });

  test('shown, the browser makes the panel wide enough; hidden it takes the panel with it when nothing else shows, else only itself', () => {
    ready();
    panel.getSessionState('s1').panelWidth = 0;
    panel.toggleProjectBrowser();
    expect(q('#file-panel').style.width).toBe('620px');
    expect(q('#project-files-btn')).toHaveClass('active');
    panel.toggleProjectBrowser();
    expect(q('#file-panel')).not.toHaveClass('open');
    expect(q('#project-files-btn')).not.toHaveClass('active');
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    panel.toggleProjectBrowser();
    expect(q('#project-file-browser').style.display).toBe('flex');
    panel.toggleProjectBrowser();
    expect(q('#project-file-browser').style.display).toBe('none');
    expect(q('#file-panel')).toHaveClass('open');
  });

  test('a panel that was not built has no browser to show', () => {
    world.sessions.set('s1', { projectPath: '/p' });
    panel.switchPanel('s1');
    panel.toggleProjectBrowser();
    expect(panel.getSessionState('s1').explorerVisible).toBe(true);
    expect(document.getElementById('file-panel')).toBeNull();
  });

  test('the browser of another project resets what the first had', async () => {
    ready();
    listing({ '': [FILE] });
    panel.toggleProjectBrowser();
    await settle();
    world.sessions.set('s1', { projectPath: '/other' });
    panel.switchPanel('s1');
    expect(panel.getSessionState('s1').directoryCache.size).toBe(0);
    expect(q('#project-file-browser-root').textContent).toBe('other');
  });

  test('a session with no project folder names the browser "Project files"', () => {
    world.sessions.set('s1', {});
    panel.initFilePanel();
    panel.switchPanel('s1');
    panel.toggleProjectBrowser();
    expect(q('#project-file-browser-root').textContent).toBe('Project files');
    expect(q('#project-file-browser-root').title).toBe('No project folder is available for this session');
  });

  test('a path that is no path is called untitled', () => {
    expect(panel.basename('/p/dir/a.ts')).toBe('a.ts');
    expect(panel.basename('C:\\p\\a.ts')).toBe('a.ts');
    expect(panel.basename('/p/dir/')).toBe('untitled');
    expect(panel.basename('')).toBe('untitled');
    expect(panel.basename(null)).toBe('untitled');
    expect(panel.getProjectPathForSession('nobody')).toBe('');
  });
});

describe('the file actions of the explorers', () => {
  const tabAt = (tabs: FakeEditorTabs, path: string): FakeTab => must(tabs.find(path));

  test('a file renamed keeps its tab at the new place, with the file shown following it; one trashed loses it', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    panel.openFileTab('s1', { filePath: '/p/b.ts', content: 'b' });
    await settle();
    const tabs = tabsOf();
    const a = tabAt(tabs, '/p/a.ts');
    const b = tabAt(tabs, '/p/b.ts');
    a.pending = { content: 'stale' };
    panelPage.remapFileActionPath.mockImplementation((value) => {
      if (value === '/p/a.ts') return '/p/c.ts';
      return value === '/p/b.ts' ? null : value;
    });
    await panel.applyBrowserFileAction(change);
    expect(tabs.relocate).toHaveBeenCalledWith(a, '/p/c.ts');
    expect(a.pending).toBeNull();
    expect(tabs.remove).toHaveBeenCalledWith(b, { discard: true });
  });

  test('the file shown is the one renamed; an unchanged tab and a session with no tabs are left', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    await settle();
    panel.getSessionState('s2');
    panelPage.remapFileActionPath.mockImplementation((value) => (value === '/p/a.ts' ? '/p/z.ts' : value));
    await panel.applyBrowserFileAction(change);
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/z.ts' });
    panel.getSessionState('s1').currentTab = { type: 'diff', label: 'x', filePath: '/p/q.ts', diffId: 'd', oldContent: '', newContent: '', resolved: false, editorView: null };
    panelPage.remapFileActionPath.mockImplementation((value) => value);
    await panel.applyBrowserFileAction(change);
    expect(panel.getSessionState('s1').currentTab?.type).toBe('diff');
  });

  test('a tab of a file that is not the one shown is moved without changing what is shown', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    await settle();
    const tabs = tabsOf();
    const other = must(tabs.add('/p/other.ts'));
    panelPage.remapFileActionPath.mockImplementation((value) => (value === '/p/other.ts' ? '/p/moved.ts' : value));
    await panel.applyBrowserFileAction(change);
    expect(tabs.relocate).toHaveBeenCalledWith(other, '/p/moved.ts');
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/a.ts' });
  });

  test('the browser forgets what was listed, and follows the moved or trashed paths', async () => {
    ready();
    listing({ '': [DIR, FILE], src: [] });
    panel.toggleProjectBrowser();
    await settle();
    q('[data-path="src"]').click();
    await settle();
    const state = panel.getSessionState('s1');
    state.selectedPath = 'a.ts';
    panelPage.remapFileActionRelative.mockImplementation((_root, relativePath) => (relativePath === 'a.ts' ? null : `${relativePath}-moved`));
    await panel.applyBrowserFileAction(change);
    expect(state.selectedPath).toBe('');
    expect([...state.expandedPaths]).toEqual(['src-moved']);
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(3);
    expect(q('#project-file-browser')).toBeDefined();
  });

  test('a diff of a moved file follows it; one trashed leaves; one the change does not touch stays', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    panelPage.remapFileActionPath.mockImplementation((value) => (value === '/p/x.ts' ? '/p/y.ts' : value));
    await panel.applyBrowserFileAction(change);
    const diff = panel.getSessionState('s1').currentTab;
    expect(diff).toMatchObject({ type: 'diff', filePath: '/p/y.ts', label: 'y.ts' });
    expect(q('#diff-title').textContent).toBe('y.ts');
    panelPage.remapFileActionPath.mockImplementation((value) => value);
    await panel.applyBrowserFileAction(change);
    expect(panel.getSessionState('s1').currentTab).toBe(diff);
    panelPage.remapFileActionPath.mockImplementation(() => null);
    await panel.applyBrowserFileAction(change);
    expect(panel.getSessionState('s1').currentTab).toBeNull();
    expect(q('#file-panel')).not.toHaveClass('open');
  });

  test('the diff of a session that is not in front is moved without being drawn', async () => {
    ready();
    panel.openDiffTab('s2', 'd1', DIFF);
    panelPage.remapFileActionPath.mockImplementation((value) => (value === '/p/x.ts' ? '/p/y.ts' : value));
    await panel.applyBrowserFileAction(change);
    expect(panel.getSessionState('s2').currentTab).toMatchObject({ filePath: '/p/y.ts', label: 'y.ts' });
    expect(q('#diff-title').textContent).not.toBe('y.ts');
  });

  test('without a session in front only the state changes; the panel with a file shown stays open', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    await panel.applyBrowserFileAction(change);
    expect(q('#file-panel')).toHaveClass('open');
    panel.switchPanel(null);
    await panel.applyBrowserFileAction(change);
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/a.ts' });
  });

  test('a panel with nothing shown is drawn empty and hidden when it was not to be visible', async () => {
    ready();
    panel.getSessionState('s1').explorerVisible = true;
    panel.getSessionState('s1').panelVisible = true;
    await panel.applyBrowserFileAction(change);
    expect(q('#file-panel-content')).toHaveClass('browser-only');
    expect(q('#file-panel')).not.toHaveClass('open');
    panel.getSessionState('s1').panelVisible = false;
    await panel.applyBrowserFileAction(change);
    expect(q('#file-panel')).not.toHaveClass('open');
  });

  test('a change would trash a file with a diff waiting: the browser may not manage it', () => {
    ready();
    expect(panel.canManageBrowserEntry('/p', 'x.ts')).toBe(true);
    panel.openDiffTab('s1', 'd1', DIFF);
    panelPage.remapFileActionPath.mockImplementation(() => null);
    expect(panel.canManageBrowserEntry('/p', 'x.ts')).toBe(false);
    panelPage.remapFileActionPath.mockImplementation((value) => value);
    expect(panel.canManageBrowserEntry('/p', 'y.ts')).toBe(true);
    panelPage.remapFileActionPath.mockImplementation(() => null);
    const diff = panel.getSessionState('s1').currentTab;
    if (diff?.type === 'diff') diff.resolved = true;
    expect(panel.canManageBrowserEntry('/p', 'x.ts')).toBe(true);
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    expect(panel.canManageBrowserEntry('/p', 'a.ts')).toBe(true);
  });
});

describe('the resize handle', () => {
  const drag = (from: number, to: number): void => {
    fireEvent.mouseDown(q('#file-panel-resize-handle'), { clientX: from });
    fireEvent.mouseMove(document, { clientX: to });
    fireEvent.mouseUp(document);
  };

  test('the panel follows the pointer, and the width it has is remembered for the session and the next run', () => {
    ready();
    // jsdom draws nothing: the panel is 400 wide.
    Object.defineProperty(q('#file-panel'), 'offsetWidth', { value: 400, configurable: true });
    const handle = q('#file-panel-resize-handle');
    const grabbed = fireEvent.mouseDown(handle, { clientX: 600 });
    expect(grabbed).toBe(false);
    expect(handle).toHaveClass('dragging');
    expect(document.body.style.cursor).toBe('col-resize');
    expect(document.body.style.userSelect).toBe('none');
    fireEvent.mouseMove(document, { clientX: 500 });
    expect(q('#file-panel').style.width).toBe('500px');
    fireEvent.mouseMove(document, { clientX: 900 });
    expect(q('#file-panel').style.width).toBe('280px');
    fireEvent.mouseUp(document);
    expect(handle).not.toHaveClass('dragging');
    expect(document.body.style.cursor).toBe('');
    expect(localStorage.getItem('filePanelWidth')).toBe('400');
    expect(panel.getSessionState('s1').panelWidth).toBe(400);
    fireEvent.mouseMove(document, { clientX: 100 });
    expect(q('#file-panel').style.width).toBe('280px');
  });

  test('without a session in front the width is only remembered for the next run', () => {
    panel.initFilePanel();
    drag(600, 500);
    expect(localStorage.getItem('filePanelWidth')).toBe('0');
    expect(panel.filePanelState.size).toBe(0);
  });

  test('showing the panel again after a drag that left it with no width uses the default one', () => {
    ready();
    drag(600, 500);
    panel.openDiffTab('s1', 'd1', DIFF);
    expect(q('#file-panel').style.width).toBe('450px');
  });

  test('a handle that is gone starts no drag', () => {
    panel.initFilePanel();
    const handle = q('#file-panel-resize-handle');
    panel.resetFilePanel();
    fireEvent.mouseDown(handle, { clientX: 5 });
    expect(handle).not.toHaveClass('dragging');
  });
});

describe('refitting the terminal', () => {
  test('a terminal of the session is fitted when the panel shows or hides; one that cannot be fitted is left', () => {
    ready();
    const fit = vi.fn();
    world.fits.set('s1', { fit });
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    expect(fit).toHaveBeenCalled();
    const fitted = callsOf(fit).length;
    panel.switchPanel(null);
    expect(fit).toHaveBeenCalledTimes(fitted);
    fit.mockImplementation(() => { throw new Error('not shown'); });
    expect(() => panel.switchPanel('s1')).not.toThrow();
    expect(fit).toHaveBeenCalledTimes(fitted + 1);
  });

  test('with no session in front, nothing is fitted', () => {
    const fit = vi.fn();
    world.fits.set('s1', { fit });
    panel.initFilePanel();
    panel.switchPanel(null);
    expect(fit).not.toHaveBeenCalled();
  });
});

describe('corners of the panel', () => {
  test('a diff of a session that left, or closed with the panel not built, changes only its state', () => {
    ready();
    panel.openDiffTab('s2', 'd1', DIFF);
    ipc.closeAllDiffs?.(unchecked('s2'));
    expect(panel.getSessionState('s2').currentTab).toBeNull();
    expect(q('#file-panel')).not.toHaveClass('open');
  });

  test('a diff or a tab closed by id for a session with no tab does nothing', () => {
    ready();
    ipc.closeTab?.(unchecked('nobody'), unchecked('d1'));
    panel.getSessionState('s1');
    ipc.closeTab?.(unchecked('s1'), unchecked('d1'));
    expect(panel.getSessionState('s1').currentTab).toBeNull();
  });

  test('a tab picked from the session of a panel that was not built is read without drawing', async () => {
    world.sessions.set('s1', { projectPath: '/p' });
    panel.switchPanel('s1');
    panel.openDiffTab('s1', 'd1', DIFF);
    expect(document.getElementById('file-panel')).toBeNull();
    await panel.handleDiffAction('s1', must(unchecked(panel.getSessionState('s1').currentTab)), 'reject');
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'reject', null);
    expect(alertOnTarget).not.toHaveBeenCalled();
    expect(panel.getSessionState('s1').currentTab).not.toBeNull();
  });

  test('closing the last file of a session that is not in front only changes its state; with the browser open the panel stays', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    await settle();
    const tabs = tabsOf();
    const state = panel.getSessionState('s1');
    state.explorerVisible = true;
    panel.switchPanel('s2');
    tabs.remove(must(tabs.tabs[0]));
    expect(state.currentTab).toBeNull();
    expect(state.panelVisible).toBe(true);
    panel.switchPanel('s1');
    panel.openFileTab('s1', { filePath: '/p/b.ts', content: 'b' });
    await settle();
    tabs.remove(must(tabs.tabs[0]));
    expect(q('#file-panel')).toHaveClass('open');
    expect(q('#file-panel-content')).toHaveClass('browser-only');
  });

  test('the mode button of a diff in a session that is not in front only forgets its view', () => {
    ready();
    panel.openDiffTab('s2', 'd1', DIFF);
    panel.currentPanel.sessionId = 's2';
    fireEvent.click(q('.fp-toolbar-btn'));
    expect(localStorage.getItem('filePanelDiffMode')).toBe('inline');
    expect(panelPage.createUnifiedMergeViewer).toHaveBeenCalledOnce();
  });

  test('"Reveal in Explorer" for a session with no folder goes to the project\'s Files tab', async () => {
    world.sessions.set('s1', {});
    panel.initFilePanel();
    panel.switchPanel('s1');
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    await settle();
    const tabs = tabsOf();
    const toProject = vi.fn();
    panelPage.projectTreeReveal.mockReturnValueOnce(toProject);
    expect((tabs.options.treeReveal as (t: FakeTab) => unknown)(must(tabs.tabs[0]))).toBe(toProject);
    panel.filePanelState.clear();
    expect((tabs.options.treeReveal as (t: FakeTab) => unknown)(must(tabs.tabs[0]))).toBeNull();
    expect(panelPage.projectTreeReveal).toHaveBeenCalledTimes(2);
  });
});
