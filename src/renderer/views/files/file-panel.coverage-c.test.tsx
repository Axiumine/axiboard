// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.tsx), third part: opening a file in the panel (from a link of the chat, from
// Go to Definition), opening a file of the project browser, the session's state when its id changes, and what restores
// the files of the last run.
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { alertOnTarget, api, setUpFilePanel, tabsOf } from '../../../../testing/page-doubles/cov12-file-panel';
import { FakeEditorTabs, panelPage, world } from '../../../../testing/page-doubles/cov12-file-panel-page';
import type { TabsCallbacks } from '../../../../testing/page-doubles/cov12-file-panel-page';
import * as panel from './file-panel';
import type { PanelFileData } from './file-panel';
import { unchecked } from '../../../../testing/stand-in';

setUpFilePanel();

const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
function ready(sessionId = 's1', projectPath = '/p'): void {
  world.sessions.set(sessionId, { projectPath });
  panel.initFilePanel();
  panel.switchPanel(sessionId);
}
const DIFF = { oldFilePath: '/p/x.ts', oldContent: 'old', newContent: 'new' };

describe('openFileInPanel', () => {
  test("reads the file and shows it in the session's tabs; the viewer is given back", async () => {
    ready();
    const viewer = await panel.openFileInPanel('s1', '/p/a.ts', { line: 5, column: 2 });
    expect(api.readFileForPanel).toHaveBeenCalledWith('/p/a.ts');
    expect(viewer).toBe(must(tabsOf().find('/p/a.ts')).panel);
    expect(q('#file-panel')).toHaveClass('open');
    expect(tabsOf().fill).toHaveBeenCalledWith(expect.anything(), 'text', expect.objectContaining({ filePath: '/p/a.ts', line: 5, column: 2 }));
  });

  test('a diff waiting for an answer comes first', async () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    await expect(panel.openFileInPanel('s1', '/p/a.ts')).resolves.toBeNull();
    expect(alertOnTarget).toHaveBeenCalledWith('Resolve or close the current diff before opening a file.');
    expect(api.readFileForPanel).not.toHaveBeenCalled();
    const diff = panel.getSessionState('s1').currentTab;
    if (diff?.type === 'diff') diff.resolved = true;
    await expect(panel.openFileInPanel('s1', '/p/a.ts')).resolves.not.toBeNull();
  });

  test('a file already open is not read again: its tab comes forward, at the line, with the focus', async () => {
    ready();
    const first = await panel.openFileInPanel('s1', '/p/a.ts');
    const viewer = unchecked<{ goToLocation: ReturnType<typeof vi.fn>; editorView: { focus: ReturnType<typeof vi.fn> } }>(must(first));
    panel.switchPanel('s2');
    const again = await panel.openFileInPanel('s1', '/p/a.ts', { line: 8, column: 1 });
    expect(again).toBe(first);
    expect(api.readFileForPanel).toHaveBeenCalledTimes(1);
    expect(viewer.goToLocation).toHaveBeenCalledWith(8, 1);
    expect(viewer.editorView.focus).toHaveBeenCalled();
    panel.switchPanel('s1');
    await panel.openFileInPanel('s1', '/p/a.ts');
    expect(viewer.goToLocation).toHaveBeenCalledTimes(1);
  });

  test('a file already open, with a diff that was answered in front: the diff goes, the file shows', async () => {
    ready();
    await panel.openFileInPanel('s1', '/p/a.ts');
    panel.openDiffTab('s1', 'd1', DIFF);
    const diff = panel.getSessionState('s1').currentTab;
    if (diff?.type === 'diff') diff.resolved = true;
    await panel.openFileInPanel('s1', '/p/a.ts');
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/a.ts' });
  });

  test('a file that cannot be read: another viewer may take it, else the reason is shown', async () => {
    ready();
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Too big' });
    await expect(panel.openFileInPanel('s1', '/p/big.bin')).resolves.toBeNull();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Too big');
    api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    await panel.openFileInPanel('s1', '/p/none.bin');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Unable to open the file.');
    api.readFileForPanel.mockRejectedValueOnce(new Error('EIO'));
    await panel.openFileInPanel('s1', '/p/io.bin');
    expect(alertOnTarget).toHaveBeenLastCalledWith('EIO');
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, code: 'binary' });
    panelPage.openUnsupportedFile.mockResolvedValueOnce(true);
    await expect(panel.openFileInPanel('s1', '/p/x.bin')).resolves.toBeNull();
    expect(alertOnTarget).toHaveBeenCalledTimes(3);
  });

  test('unsaved text of a file that is gone is shown to be saved again; a page without drafts reads none', async () => {
    ready();
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Gone' });
    api.getDraft.mockReturnValueOnce({ base: 'kept' });
    await panel.openFileInPanel('s1', '/p/gone.md');
    expect(tabsOf().fill).toHaveBeenCalledWith(expect.anything(), 'kept', expect.objectContaining({ missing: true }));
    Reflect.deleteProperty(api, 'getDraft');
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Gone too' });
    await panel.openFileInPanel('s1', '/p/gone2.md');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Gone too');
  });

  test('an answer that comes when the session left, another file was asked for, or the tab changed is dropped', async () => {
    ready();
    let late: (value: PanelFileData) => void = () => {};
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const left = panel.openFileInPanel('s1', '/p/a.ts');
    panel.switchPanel('s2');
    late({ ok: true, content: 'x' });
    await expect(left).resolves.toBeNull();
    panel.switchPanel('s1');
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const first = panel.openFileInPanel('s1', '/p/b.ts');
    const second = panel.openFileInPanel('s1', '/p/c.ts');
    late({ ok: true, content: 'b' });
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.not.toBeNull();
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const changed = panel.openFileInPanel('s1', '/p/d.ts');
    panel.openDiffTab('s1', 'd1', DIFF);
    late({ ok: true, content: 'd' });
    await expect(changed).resolves.toBeNull();
    panel.rekeyFilePanelState('s1', 's9');
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    panel.getSessionState('s9').currentTab = null;
    panel.switchPanel('s9');
    const orphan = panel.openFileInPanel('s9', '/p/e.ts');
    late({ ok: true, content: 'e' });
    await orphan;
  });

  test('a file whose tab cannot be found after opening gives nothing', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    const tabs = tabsOf();
    await settle();
    const find = vi.spyOn(tabs, 'find');
    find.mockImplementation((path: string) => (path === '/p/z.ts' ? null : (tabs.tabs.find((tab) => tab.path === path) ?? null)));
    await expect(panel.openFileInPanel('s1', '/p/z.ts')).resolves.toBeNull();
  });
});

describe('a file of the project browser', () => {
  const listing = (entries: unknown[]) => api.listProjectDirectory.mockResolvedValue({ ok: true, entries });
  const FILE = { name: 'a.ts', relativePath: 'a.ts', type: 'file', viewable: true };

  test('is previewed in the panel when its row is picked', async () => {
    ready();
    listing([FILE]);
    panel.toggleProjectBrowser();
    await settle();
    api.readProjectFile.mockResolvedValueOnce({ ok: true, content: 'preview', filePath: '/p/a.ts' });
    q('[data-path="a.ts"]').click();
    await settle();
    expect(api.readProjectFile).toHaveBeenCalledWith('/p', 'a.ts');
    expect(panel.getSessionState('s1').selectedPath).toBe('a.ts');
    expect(tabsOf().find('/p/a.ts')?.loaded).toBe(true);
    expect(q('#file-panel')).toHaveClass('open');
  });

  test('a file already open is shown from its tab, without a new read', async () => {
    ready();
    listing([FILE]);
    await panel.openFileInPanel('s1', '/p/a.ts');
    panel.toggleProjectBrowser();
    await settle();
    q('[data-path="a.ts"]').click();
    await settle();
    expect(api.readProjectFile).not.toHaveBeenCalled();
  });

  test('a diff waiting for an answer comes first; with no project folder nothing opens', async () => {
    ready();
    listing([FILE]);
    panel.toggleProjectBrowser();
    await settle();
    panel.openDiffTab('s1', 'd1', DIFF);
    q('[data-path="a.ts"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('Resolve or close the current diff before previewing another file');
    expect(api.readProjectFile).not.toHaveBeenCalled();
    world.sessions.set('s1', {});
    panel.switchPanel('s1');
    expect(q('.project-file-browser-message.empty').textContent).toBe('No project folder available');
  });

  test('a file that cannot be previewed is said in the browser; another viewer may take it', async () => {
    ready();
    listing([FILE]);
    panel.toggleProjectBrowser();
    await settle();
    api.readProjectFile.mockResolvedValueOnce({ ok: false, error: 'Binary file' });
    q('[data-path="a.ts"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('Binary file');
    expect(panel.getSessionState('s1').selectedPath).toBe('');
    api.readProjectFile.mockResolvedValueOnce({ ok: false });
    q('[data-path="a.ts"]').click();
    await settle();
    expect(q('.project-file-browser-message.error').textContent).toBe('Unable to preview file');
    api.readProjectFile.mockResolvedValueOnce({ ok: false });
    panelPage.openUnsupportedFile.mockResolvedValueOnce(true);
    q('[data-path="a.ts"]').click();
    await settle();
    expect(panelPage.openUnsupportedFile).toHaveBeenLastCalledWith({ ok: false }, '/p/a.ts', '/p');
  });

  test('a preview for a session that left, or after the folder changed, or another pick, is dropped', async () => {
    ready();
    listing([FILE, { name: 'b.ts', relativePath: 'b.ts', type: 'file', viewable: true }]);
    panel.toggleProjectBrowser();
    await settle();
    let late: (value: PanelFileData) => void = () => {};
    api.readProjectFile.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    q('[data-path="a.ts"]').click();
    q('[data-path="b.ts"]').click();
    late({ ok: false, error: 'late' });
    await settle();
    expect(panel.getSessionState('s1').browserError).toBe('');
    api.readProjectFile.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    q('[data-path="b.ts"]').click();
    world.sessions.set('s1', { projectPath: '/q' });
    panel.switchPanel('s1');
    late({ ok: true, content: 'x', filePath: '/p/b.ts' });
    await settle();
    expect(FakeEditorTabs.all.flatMap((tabs) => tabs.tabs.map((tab) => tab.path))).not.toContain('/p/b.ts');
  });

  test('an error for a session that is not in front is kept, not drawn', async () => {
    ready();
    listing([FILE]);
    panel.toggleProjectBrowser();
    await settle();
    let late: (value: PanelFileData) => void = () => {};
    api.readProjectFile.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    q('[data-path="a.ts"]').click();
    panel.switchPanel('s2');
    late({ ok: false, error: 'Unreadable' });
    await settle();
    expect(panel.getSessionState('s1').browserError).toBe('Unreadable');
  });

  test('a session that was replaced under its id during the read is not drawn into', async () => {
    ready();
    listing([FILE]);
    panel.toggleProjectBrowser();
    await settle();
    let late: (value: PanelFileData) => void = () => {};
    api.readProjectFile.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    q('[data-path="a.ts"]').click();
    const state = must(panel.filePanelState.get('s1'));
    panel.filePanelState.delete('s1');
    late({ ok: true, content: 'x', filePath: '/p/a.ts' });
    await settle();
    expect(state.currentTab).toBeNull();
  });
});

describe('the state of a session when it is closed', () => {
  test('goes with its tabs and its slot, and the session in front shows nothing of it', async () => {
    ready();
    await panel.openFileInPanel('s1', '/p/a.ts');
    const state = panel.getSessionState('s1');
    const tabs = tabsOf(0);
    panel.forgetFilePanelState('s1');
    expect(panel.filePanelState.has('s1')).toBe(false);
    expect(tabs.destroy).toHaveBeenCalledOnce();
    expect(state.editors).toBe(tabs);
  });

  test('takes its diff view with it, and leaves the other sessions as they are', () => {
    ready();
    panel.openDiffTab('s1', 'd1', DIFF);
    const tab = panel.getSessionState('s1').currentTab;
    if (tab?.type !== 'diff') throw new Error('no diff');
    const view = must(tab.editorView);
    const other = panel.getSessionState('s2');
    panel.forgetFilePanelState('s1');
    expect(view.destroy).toHaveBeenCalledOnce();
    expect(panel.filePanelState.has('s1')).toBe(false);
    expect(panel.filePanelState.get('s2')).toBe(other);
  });

  test('stays while text typed in a tab could not be written to its draft, and a session with no state is no matter', async () => {
    ready();
    await panel.openFileInPanel('s1', '/p/a.ts');
    panelPage.flushViewerDrafts.mockReturnValueOnce(false);
    panel.forgetFilePanelState('s1');
    expect(panel.filePanelState.has('s1')).toBe(true);
    expect(tabsOf(0).destroy).not.toHaveBeenCalled();
    panel.forgetFilePanelState('s1');
    expect(panel.filePanelState.has('s1')).toBe(false);
    panelPage.flushViewerDrafts.mockClear();
    panel.forgetFilePanelState('nobody');
    expect(panelPage.flushViewerDrafts).not.toHaveBeenCalled();
  });

  test('a state with no tabs goes as well', () => {
    ready();
    panel.getSessionState('s3');
    panel.forgetFilePanelState('s3');
    expect(panel.filePanelState.has('s3')).toBe(false);
  });
});

describe('the state of a session when its id changes', () => {
  test('moves to the new id with its tabs, and a state the new id had is dropped with its tabs', async () => {
    ready();
    await panel.openFileInPanel('s1', '/p/a.ts');
    const moved = panel.getSessionState('s1');
    const replaced = panel.getSessionState('s2');
    replaced.editors = unchecked<never>(new FakeEditorTabs(document.createElement('div'), unchecked<TabsCallbacks>({})));
    panel.rekeyFilePanelState('s1', 's2');
    expect(panel.filePanelState.get('s2')).toBe(moved);
    expect(panel.filePanelState.has('s1')).toBe(false);
    expect(moved.editors && tabsOf(0).setStorageKey).toHaveBeenCalledWith('filePanelTabs:s2');
    expect(FakeEditorTabs.all.at(-1)?.destroy).toHaveBeenCalledOnce();
    panel.rekeyFilePanelState('nobody', 's3');
    expect(panel.filePanelState.has('s3')).toBe(false);
  });

  test('a state with no tabs of its own is moved as well; the same id is not replaced by itself', () => {
    ready();
    const state = panel.getSessionState('s1');
    panel.rekeyFilePanelState('s1', 's1');
    expect(panel.filePanelState.get('s1')).toBe(state);
    panel.rekeyFilePanelState('s1', 's2');
    expect(panel.filePanelState.get('s2')).toBe(state);
    const other = panel.getSessionState('s5');
    other.editors = null;
    panel.getSessionState('s6');
    panel.rekeyFilePanelState('s5', 's6');
    expect(panel.filePanelState.get('s6')).toBe(other);
  });

  test('the session in front that takes the id shows its panel again, with its browser button', async () => {
    ready();
    await panel.openFileInPanel('s1', '/p/a.ts');
    panel.getSessionState('s1').explorerVisible = true;
    world.sessions.set('s2', { projectPath: '/p' });
    panel.currentPanel.sessionId = 's2';
    panel.rekeyFilePanelState('s1', 's2');
    expect(q('#project-files-btn')).toHaveClass('active');
    expect(q('#file-panel')).toHaveClass('open');
  });

  test('the session in front with nothing to show is left as it is', () => {
    ready('s2');
    panel.getSessionState('s1');
    panel.rekeyFilePanelState('s1', 's2');
    expect(q('#file-panel')).not.toHaveClass('open');
    panel.switchPanel('s2');
    panel.getSessionState('s2').panelVisible = true;
    panel.rekeyFilePanelState('s9', 's2');
    expect(q('#file-panel')).not.toHaveClass('open');
  });
});

describe('the files of the last run', () => {
  test('come back with their session: the tab used last is shown', async () => {
    ready();
    panel.switchPanel('s9');
    localStorage.setItem('filePanelTabs:s9', '[]');
    FakeEditorTabs.all.length = 0;
    const original = panelPage.editorTabs.getMockImplementation();
    panelPage.editorTabs.mockImplementation(
      () =>
        class extends FakeEditorTabs {
          constructor(host: HTMLElement, options: TabsCallbacks) {
            super(host, options);
            this.last = this.add('/p/last.ts');
          }
        },
    );
    world.sessions.set('s9', { projectPath: '/p' });
    panel.switchPanel('s9');
    await settle();
    expect(panel.getSessionState('s9').currentTab).toEqual({ type: 'file', filePath: '/p/last.ts' });
    expect(q('#file-panel')).toHaveClass('open');
    if (original) panelPage.editorTabs.mockImplementation(original);
  });

  test('nothing comes back without a saved list, without the split, after the tabs were made, or with a tab already shown', () => {
    ready();
    panel.switchPanel('s2');
    expect(FakeEditorTabs.all).toHaveLength(0);
    localStorage.setItem('filePanelTabs:s3', '[]');
    panel.switchPanel('s3');
    expect(FakeEditorTabs.all).toHaveLength(1);
    expect(panel.getSessionState('s3').currentTab).toBeNull();
    panel.switchPanel('s3');
    expect(FakeEditorTabs.all).toHaveLength(1);
    panel.getSessionState('s4').currentTab = { type: 'file', filePath: '/p/shown.ts' };
    localStorage.setItem('filePanelTabs:s4', '[]');
    panel.switchPanel('s4');
    expect(panel.getSessionState('s4').currentTab).toEqual({ type: 'file', filePath: '/p/shown.ts' });
    panel.resetFilePanel();
    localStorage.setItem('filePanelTabs:s5', '[]');
    const before = FakeEditorTabs.all.length;
    panel.switchPanel('s5');
    expect(FakeEditorTabs.all).toHaveLength(before);
  });
});
