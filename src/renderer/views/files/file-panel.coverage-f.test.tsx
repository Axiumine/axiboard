// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.tsx), sixth part: the file actions of the explorers (a file renamed, moved or
// trashed).
import { describe, expect, test } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { api, setUpFilePanel, tabsOf } from '../../../../testing/page-doubles/cov12-file-panel';
import { panelPage } from '../../../../testing/page-doubles/cov12-file-panel-page';
import type { FakeEditorTabs, FakeTab } from '../../../../testing/page-doubles/cov12-file-panel-page';
import { change, DIFF, DIR, FILE, listing, q, ready, settle } from '../../../../testing/page-doubles/cov12-file-panel-rig';
import * as panel from './file-panel';

setUpFilePanel();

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
