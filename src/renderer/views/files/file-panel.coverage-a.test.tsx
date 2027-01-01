// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.tsx), first part: building it beside the terminals, the header's controls, the
// messages of the main process, and the diffs (opening, showing, accepting, rejecting, saving, closing).
import { fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { alertOnTarget, api, buildPage, ipc, setUpFilePanel, tabsOf } from '../../../../testing/page-doubles/cov12-file-panel';
import { panelPage } from '../../../../testing/page-doubles/cov12-file-panel-page';
import * as panel from './file-panel';
import { unchecked } from '../../../../testing/stand-in';

setUpFilePanel();

const DIFF = { oldFilePath: '/p/src/a.ts', oldContent: 'old', newContent: 'new' };
const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const shown = (selector: string): boolean => q(selector).style.display !== 'none';
/** The panel built and a session in front. */
function ready(sessionId = 's1'): void {
  panel.initFilePanel();
  panel.switchPanel(sessionId);
}
const settle = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('building the panel', () => {
  test('nothing without the terminal area or its terminals', () => {
    document.getElementById('terminals')?.remove();
    panel.initFilePanel();
    expect(document.getElementById('terminal-split')).toBeNull();
    document.getElementById('terminal-area')?.remove();
    panel.initFilePanel();
    expect(document.getElementById('terminal-split')).toBeNull();
    expect(api.onMcpOpenDiff).not.toHaveBeenCalled();
  });

  test('the terminals go into the split, the panel follows them, and the messages are listened to', () => {
    panel.initFilePanel();
    const split = q('#terminal-split');
    expect(split.firstElementChild?.id).toBe('terminals');
    expect(split.querySelector('#file-panel')).not.toBeNull();
    expect(Object.keys(ipc).sort((x, y) => x.localeCompare(y))).toEqual(['closeAllDiffs', 'closeTab', 'diffResolved', 'openDiff', 'openFile']);
  });

  test('the chat goes into the split too, between the terminals and the panel: Chat keeps the file panel', () => {
    const chat = document.createElement('div');
    chat.id = 'chat-view';
    q('#terminal-area').appendChild(chat);
    panel.initFilePanel();
    expect([...q('#terminal-split').children].slice(0, 2).map((el) => el.id)).toEqual(['terminals', 'chat-view']);
  });

  test('the header gets the browser button and the IDE Emulation mark before its stop button; without a stop button, at the end', () => {
    panel.initFilePanel();
    const ids = Array.from(q('#terminal-header-controls').children).map((el) => el.id || el.className);
    expect(ids).toEqual(['project-files-btn', 'mcp-toggle enabled', 'terminal-stop-btn']);
  });

  test('a header with no stop button takes them at the end; a page with no header has none', () => {
    document.getElementById('terminal-stop-btn')?.remove();
    panel.initFilePanel();
    expect(Array.from(q('#terminal-header-controls').children).map((el) => el.id || el.className)).toEqual(['project-files-btn', 'mcp-toggle enabled']);
    panel.resetFilePanel();
    buildPage();
    document.getElementById('terminal-header-controls')?.remove();
    panel.initFilePanel();
    expect(document.getElementById('project-files-btn')).toBeNull();
    panel.switchPanel('s1');
    panel.setSessionMcpActive('s1', true);
    expect(panel.getSessionState('s1').mcpActive).toBe(true);
  });

  test('the IDE Emulation mark shows while the session in front has it', () => {
    ready();
    const mark = q('.mcp-toggle');
    expect(mark.style.display).toBe('none');
    panel.setSessionMcpActive('s1', true);
    expect(mark.style.display).toBe('');
    panel.setSessionMcpActive('s2', true);
    panel.switchPanel('s2');
    expect(mark.style.display).toBe('');
    panel.switchPanel('s1');
    panel.setSessionMcpActive('s1', false);
    expect(mark.style.display).toBe('none');
    panel.switchPanel(null);
    expect(mark.style.display).toBe('none');
  });

  test('the page reads the session in front by name', () => {
    ready('s7');
    expect(panel.currentPanel.sessionId).toBe('s7');
    panel.currentPanel.sessionId = 's8';
    expect(panel.currentPanel.sessionId).toBe('s8');
    expect(panel.getFilePanelState()).toBe(panel.filePanelState);
  });

  test('a panel that was never built has nothing to show or hide', () => {
    expect(() => {
      panel.switchPanel('s1');
      panel.switchPanel(null);
      panel.toggleProjectBrowser();
    }).not.toThrow();
    expect(document.getElementById('file-panel')).toBeNull();
  });
});

describe('the messages of the main process', () => {
  test('a diff opens its tab, a file its tab; all the diffs close; one diff closes by its id', () => {
    ready();
    ipc.openDiff?.(unchecked('s1'), unchecked('d1'), unchecked(DIFF));
    expect(panel.getSessionState('s1').currentTab).toMatchObject({ type: 'diff', diffId: 'd1', label: 'a.ts' });
    ipc.closeTab?.(unchecked('s1'), unchecked('other'));
    expect(panel.getSessionState('s1').currentTab?.type).toBe('diff');
    ipc.closeTab?.(unchecked('s1'), unchecked('d1'));
    expect(panel.getSessionState('s1').currentTab).toBeNull();
    ipc.openDiff?.(unchecked('s1'), unchecked('d2'), unchecked(DIFF));
    ipc.closeAllDiffs?.(unchecked('s1'));
    expect(panel.getSessionState('s1').currentTab).toBeNull();
    ipc.openFile?.(unchecked('s1'), unchecked({ filePath: '/p/src/b.ts', content: 'b' }));
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/src/b.ts' });
    ipc.closeAllDiffs?.(unchecked('s1'));
    ipc.closeAllDiffs?.(unchecked('nobody'));
    expect(panel.getSessionState('s1').currentTab?.type).toBe('file');
  });

  test('a diff answered on a paired phone goes; one the window answered stays; a file stays as it is', () => {
    ready();
    ipc.diffResolved?.(unchecked('s1'), unchecked('d1'));
    panel.openDiffTab('s1', 'd1', DIFF);
    ipc.diffResolved?.(unchecked('nobody'), unchecked('d1'));
    expect(panel.getSessionState('s1').currentTab).not.toBeNull();
    const diff = panel.getSessionState('s1').currentTab;
    if (diff?.type === 'diff') diff.resolved = true;
    ipc.diffResolved?.(unchecked('s1'), unchecked('d1'));
    expect(panel.getSessionState('s1').currentTab).toBe(diff);
    if (diff?.type === 'diff') diff.resolved = false;
    ipc.diffResolved?.(unchecked('s1'), unchecked('d1'));
    expect(panel.getSessionState('s1').currentTab).toBeNull();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    ipc.diffResolved?.(unchecked('s1'), unchecked('d1'));
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/a.ts' });
  });
});

describe('a diff', () => {
  test('is drawn in the panel with its label, its path and the buttons to answer it', () => {
    ready();
    panel.openDiffTab('s1', 'd1', { ...DIFF, tabName: 'Edit a.ts' });
    expect(q('#file-panel')).toHaveClass('open');
    expect(q('#file-panel').style.width).toBe('450px');
    expect(q('#diff-title').textContent).toBe('Edit a.ts');
    expect(q('#diff-path').textContent).toBe('/p/src/a.ts');
    expect(shown('#file-panel-diff')).toBe(true);
    expect(shown('#file-panel-viewer')).toBe(false);
    expect(q('#file-panel-actions').style.display).toBe('flex');
    expect(panelPage.createMergeViewer).toHaveBeenCalledWith(q('#file-panel-body'), 'old', 'new', '/p/src/a.ts');
    expect(q('.fp-toolbar-btn').textContent).toBe('Inline');
  });

  test('a diff of a session that is not in front waits for its turn; the diff before it goes', () => {
    ready();
    panel.openDiffTab('s2', 'd1', DIFF);
    expect(q('#file-panel')).not.toHaveClass('open');
    panel.switchPanel('s2');
    expect(q('#file-panel')).toHaveClass('open');
    const first = panel.getSessionState('s2').currentTab;
    panel.openDiffTab('s2', 'd2', { ...DIFF, oldFilePath: '' });
    const view = unchecked<{ destroy: ReturnType<typeof vi.fn> }>(Reflect.get(must(panelPage.createMergeViewer.mock.results[0]), 'value'));
    expect(view.destroy).toHaveBeenCalledOnce();
    expect(first).not.toBe(panel.getSessionState('s2').currentTab);
    expect(q('#diff-title').textContent).toBe('untitled');
    expect(q('#diff-path').textContent).toBe('');
  });

  test('shown again it is put back as it was; an answered one has no buttons', () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    const body = q('#file-panel-body');
    expect(body.children).toHaveLength(1);
    panel.switchPanel('s1');
    expect(panelPage.createMergeViewer).toHaveBeenCalledTimes(1);
    expect(body.children).toHaveLength(1);
    const tab = panel.getSessionState('s1').currentTab;
    if (tab?.type === 'diff') tab.resolved = true;
    panel.switchPanel('s1');
    expect(q('#file-panel-actions').style.display).toBe('none');
  });

  test('the mode button switches to the inline view and remembers it', () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    const first = unchecked<{ destroy: ReturnType<typeof vi.fn> }>(Reflect.get(must(panelPage.createMergeViewer.mock.results[0]), 'value'));
    fireEvent.click(must(Array.from(document.querySelectorAll<HTMLElement>('.fp-toolbar-btn')).find((el) => el.textContent === 'Inline')));
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(panelPage.createUnifiedMergeViewer).toHaveBeenCalledOnce();
    expect(localStorage.getItem('filePanelDiffMode')).toBe('inline');
    expect(q('.fp-toolbar-btn').textContent).toBe('Side-by-Side');
    expect(q('.fp-toolbar-btn').title).toBe('Switch to side-by-side diff');
    fireEvent.click(q('.fp-toolbar-btn'));
    expect(localStorage.getItem('filePanelDiffMode')).toBe('side-by-side');
    expect(panelPage.createMergeViewer).toHaveBeenCalledTimes(2);
  });

  test('the mode button with no diff shown, or a file, only changes the setting', () => {
    ready();
    fireEvent.click(q('.fp-toolbar-btn'));
    expect(localStorage.getItem('filePanelDiffMode')).toBe('inline');
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    fireEvent.click(q('.fp-toolbar-btn'));
    expect(panelPage.createUnifiedMergeViewer).not.toHaveBeenCalled();
    panel.switchPanel(null);
    fireEvent.click(q('.fp-toolbar-btn'));
    expect(localStorage.getItem('filePanelDiffMode')).toBe('inline');
  });

  test('a saved mode starts the panel inline; a click on the view focuses it', () => {
    localStorage.setItem('filePanelDiffMode', 'inline');
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    expect(panelPage.createUnifiedMergeViewer).toHaveBeenCalledOnce();
    const view = unchecked<{ dom: HTMLElement }>(Reflect.get(must(panelPage.createUnifiedMergeViewer.mock.results[0]), 'value'));
    const focus = vi.spyOn(view.dom, 'focus');
    view.dom.click();
    expect(focus).toHaveBeenCalledOnce();
  });
});

describe('answering a diff', () => {
  const diffOf = (): Extract<NonNullable<ReturnType<typeof panel.getSessionState>['currentTab']>, { type: 'diff' }> => {
    const tab = panel.getSessionState('s1').currentTab;
    if (tab?.type !== 'diff') throw new Error('no diff');
    return tab;
  };

  test('Accept sends the answer as it is when nothing was edited', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    fireEvent.click(q('.file-panel-accept-btn'));
    await settle();
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'accept', null);
    expect(diffOf().resolved).toBe(true);
    expect(q('#file-panel-actions').style.display).toBe('none');
  });

  test('Accept sends what the user typed in the editable side, in a side by side view', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    panelPage.diffEditorText.mockReturnValueOnce('new (edited)');
    fireEvent.click(q('.file-panel-accept-btn'));
    await settle();
    expect(panelPage.diffEditorText).toHaveBeenCalled();
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'accept-edited', 'new (edited)');
  });

  test('in the inline view the text of the one view is what is sent', async () => {
    localStorage.setItem('filePanelDiffMode', 'inline');
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    panelPage.diffEditorText.mockReturnValueOnce('typed');
    fireEvent.click(q('.file-panel-accept-btn'));
    await settle();
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'accept-edited', 'typed');
  });

  test('an editor with no editable side, or no editor, gives nothing to send', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    const view = must(diffOf().editorView);
    delete view.b;
    await panel.handleDiffAction('s1', diffOf(), 'accept');
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'accept', null);
    panel.openDiffTab('s1', 'd2', DIFF);
    const second = diffOf();
    second.editorView = null;
    await panel.handleDiffAction('s1', second, 'accept');
    expect(api.mcpDiffResponse).toHaveBeenLastCalledWith('s1', 'd2', 'accept', null);
  });

  test('Reject answers no; a diff that is already answered is not answered twice', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    fireEvent.click(q('.file-panel-reject-btn'));
    await settle();
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'reject', null);
    await panel.handleDiffAction('s1', diffOf(), 'reject');
    expect(api.mcpDiffResponse).toHaveBeenCalledTimes(1);
  });

  test('a phone that answered first closes the diff and the user is told', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    api.mcpDiffResponse.mockReturnValueOnce(Promise.resolve(false));
    await panel.handleDiffAction('s1', diffOf(), 'reject');
    expect(alertOnTarget).toHaveBeenCalledWith('This change was already answered on a paired phone, so your answer was not used.');
    expect(panel.getSessionState('s1').currentTab).toBeNull();
  });
});

describe('closing and saving a diff', () => {
  test('the x of an unanswered diff rejects it and leaves; one already answered just leaves', () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    fireEvent.click(q('.fp-close-btn'));
    expect(api.mcpDiffResponse).toHaveBeenCalledWith('s1', 'd1', 'reject', null);
    expect(panel.getSessionState('s1').currentTab).toBeNull();
    expect(q('#file-panel')).not.toHaveClass('open');
    panel.openDiffTab('s1', 'd2', DIFF);
    const tab = panel.getSessionState('s1').currentTab;
    if (tab?.type === 'diff') tab.resolved = true;
    panel.handleClose();
    expect(api.mcpDiffResponse).toHaveBeenCalledTimes(1);
  });

  test('the x does nothing without a session in front', () => {
    panel.initFilePanel();
    expect(() => panel.handleClose()).not.toThrow();
  });

  test("the x of a file closes its tab in the session's tabs; with the tab gone, the panel closes", () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    panel.handleClose();
    expect(tabsOf().close).toHaveBeenCalledOnce();
    panel.switchPanel('s2');
    panel.getSessionState('s2').currentTab = { type: 'file', filePath: '/nowhere' };
    panel.handleClose();
    expect(panel.getSessionState('s2').currentTab).toBeNull();
    panel.getSessionState('s3').currentTab = null;
    panel.switchPanel('s3');
    panel.handleClose();
    expect(q('#file-panel')).not.toHaveClass('open');
  });

  test('Save writes the edited text and says "Saved!" once it is saved', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    panelPage.diffEditorText.mockReturnValueOnce('new (edited)');
    fireEvent.click(q('.fp-save-btn'));
    await vi.waitFor(() => expect(panelPage.flashButtonText).toHaveBeenCalledWith(q('.fp-save-btn'), 'Saved!'));
    expect(api.saveFileForPanel).toHaveBeenCalledWith('/p/src/a.ts', 'new (edited)');
  });

  test('Save is held to the file as it was read, then as last written', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', { ...DIFF, oldVersion: 'v1' });
    api.saveFileForPanel.mockResolvedValueOnce({ ok: true, version: 'v2' });
    await panel.handleDiffSave();
    await panel.handleDiffSave();
    expect(api.saveFileForPanel.mock.calls.map((call) => call[2])).toEqual([{ expectedVersion: 'v1' }, { expectedVersion: 'v2' }]);
  });

  const changed = (version: string) => ({ ok: false, code: 'CHANGED', version });
  /** Answers the question about a file changed on disk, once it is up. */
  const answer = async (button: '.add-project-add-btn' | '.add-project-cancel-btn'): Promise<void> => {
    await vi.waitFor(() => expect(q('.gg-confirm-dialog')).toHaveTextContent('The file changed on disk'));
    q(`.gg-confirm-dialog ${button}`).click();
  };

  test('a file changed since the diff was made is written over only after a yes, asked again when it changed again', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', { ...DIFF, oldVersion: 'v1' });
    api.saveFileForPanel.mockResolvedValueOnce(changed('v2'));
    const refused = panel.handleDiffSave();
    await answer('.add-project-cancel-btn');
    await refused;
    expect(api.saveFileForPanel).toHaveBeenCalledOnce();
    expect(alertOnTarget).not.toHaveBeenCalled();
    expect(panelPage.flashButtonText).not.toHaveBeenCalled();

    api.saveFileForPanel.mockResolvedValueOnce(changed('v2')).mockResolvedValueOnce(changed('v3'));
    const saved = panel.handleDiffSave();
    await answer('.add-project-add-btn');
    await answer('.add-project-add-btn');
    await saved;
    expect(api.saveFileForPanel.mock.calls.slice(1).map((call) => call[2])).toEqual([{ expectedVersion: 'v1' }, { expectedVersion: 'v2' }, { expectedVersion: 'v3' }]);
    expect(panelPage.flashButtonText).toHaveBeenCalledOnce();
  });

  test('a diff closed while the question is up is not written, and a save with no answer says so', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', { ...DIFF, oldVersion: 'v1' });
    api.saveFileForPanel.mockResolvedValueOnce(null);
    await panel.handleDiffSave();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not save the file.');
    api.saveFileForPanel.mockResolvedValueOnce(changed('v2'));
    const pending = panel.handleDiffSave();
    await vi.waitFor(() => q('.gg-confirm-dialog'));
    ipc.closeTab?.(unchecked('s1'), unchecked('d1'));
    await answer('.add-project-add-btn');
    await pending;
    expect(api.saveFileForPanel).toHaveBeenCalledTimes(2);
  });

  test('a save that failed says so and why, whether the host answers it or throws; in the inline view the one view is saved', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false, error: 'No space' });
    await panel.handleDiffSave();
    expect(alertOnTarget).toHaveBeenLastCalledWith('No space');
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false });
    await panel.handleDiffSave();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not save the file.');
    api.saveFileForPanel.mockRejectedValueOnce(new Error('Disk gone'));
    await panel.handleDiffSave();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Disk gone');
    expect(alertOnTarget).toHaveBeenCalledTimes(3);
    expect(panelPage.flashButtonText).not.toHaveBeenCalled();
    fireEvent.click(q('.fp-toolbar-btn'));
    panelPage.diffEditorText.mockReturnValueOnce('inline text');
    await panel.handleDiffSave();
    expect(api.saveFileForPanel).toHaveBeenLastCalledWith('/p/src/a.ts', 'inline text');
  });

  test('nothing is saved without a diff, an editor, a path, or an editable side', async () => {
    ready();
    await panel.handleDiffSave();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    await panel.handleDiffSave();
    panel.openDiffTab('s1', 'd1', DIFF);
    const tab = panel.getSessionState('s1').currentTab;
    if (tab?.type !== 'diff') throw new Error('no diff');
    delete must(tab.editorView).b;
    await panel.handleDiffSave();
    tab.filePath = '';
    await panel.handleDiffSave();
    tab.editorView = null;
    await panel.handleDiffSave();
    panel.switchPanel(null);
    await panel.handleDiffSave();
    expect(api.saveFileForPanel).not.toHaveBeenCalled();
  });

  test('saving with the toolbar gone does not flash', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    document.querySelector('.fp-save-btn')?.remove();
    await panel.handleDiffSave();
    expect(panelPage.flashButtonText).not.toHaveBeenCalled();
  });
});
