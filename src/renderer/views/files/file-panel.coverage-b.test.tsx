// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.tsx), second part: a session's file tabs (made on first use, what the viewers and
// the tabs call back, reading a tab's file, restoring the tabs of the last run), opening a file in the panel, the
// session's state when its id changes, and showing the panel for another session.
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { alertOnTarget, api, setUpFilePanel, tabsOf } from '../../../../testing/page-doubles/cov12-file-panel';
import { panelPage, viewers, world } from '../../../../testing/page-doubles/cov12-file-panel-page';
import type { FakeEditorTabs, FakeTab } from '../../../../testing/page-doubles/cov12-file-panel-page';
import * as panel from './file-panel';
import type { PanelFileData } from './file-panel';
import { unchecked } from '../../../../testing/stand-in';

setUpFilePanel();

const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
function ready(sessionId = 's1', projectPath = '/p'): void {
  world.sessions.set(sessionId, { projectPath });
  panel.initFilePanel();
  panel.switchPanel(sessionId);
}
/** A file shown in the session's tabs, loaded. */
async function shownFile(filePath = '/p/a.ts'): Promise<{ tabs: FakeEditorTabs; tab: FakeTab }> {
  panel.openFileTab('s1', { filePath, content: 'text' });
  await settle();
  const tabs = tabsOf();
  return { tabs, tab: must(tabs.find(filePath)) };
}

describe('the first file of a session', () => {
  test('gives it its tabs, in a slot of the skeleton, and shows the panel; the file is read in when it is shown', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'from the CLI', line: 3 });
    const tabs = tabsOf();
    expect(tabs.options.storageKey).toBe('filePanelTabs:s1');
    expect(q('#file-panel')).toHaveClass('open');
    expect(document.querySelectorAll('#file-panel-viewer .file-panel-session')).toHaveLength(1);
    await settle();
    expect(tabs.fill).toHaveBeenCalledWith(tabs.find('/p/a.ts'), 'from the CLI', { filePath: '/p/a.ts', content: 'from the CLI', line: 3 });
    expect(q('.file-panel-session').style.display).toBe('flex');
    expect(tabs.activate).toHaveBeenCalledOnce();
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/p/a.ts' });
  });

  test('a panel that was not built asks for a slot of its own', () => {
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'a' });
    expect(tabsOf().host).toHaveClass('file-panel-session');
    expect(document.getElementById('file-panel')).toBeNull();
  });

  test('a file already loaded is filled with what came; one with unsaved changes is left and moved to the line', async () => {
    ready();
    const { tabs, tab } = await shownFile();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'newer' });
    expect(tabs.fill).toHaveBeenLastCalledWith(tab, 'newer', { filePath: '/p/a.ts', content: 'newer' });
    const fills = tabs.fill.mock.calls.length;
    const viewer = must(tab.panel);
    viewer.dirty = true;
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'ignored', line: 9, column: 2 });
    expect(viewer.goToLocation).toHaveBeenCalledWith(9, 2);
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'ignored' });
    expect(viewer.goToLocation).toHaveBeenCalledOnce();
    expect(tabs.fill).toHaveBeenCalledTimes(fills);
  });

  test('a file of a session that is not in front does not show the panel yet', () => {
    ready();
    panel.openFileTab('s2', { filePath: '/p/a.ts', content: 'a' });
    expect(q('#file-panel')).not.toHaveClass('open');
    panel.switchPanel('s2');
    expect(q('#file-panel')).toHaveClass('open');
  });
});

describe('what the tabs and the viewers call back', () => {
  test('a viewer saves through main, pops out and closes through the tabs', async () => {
    ready();
    const { tabs, tab } = await shownFile();
    const created = tabs.options.createPanel(document.createElement('div'), tab, { history: { back: [], forward: [] }, shared: 1 });
    expect(created.options).toMatchObject({ language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true, shared: 1 });
    const options = unchecked<{ onSave(p: string, c: string, o?: object): unknown; onPopOut(): void; onClose(): void; openFile(p: string, at?: object): unknown }>(created.options);
    await options.onSave('/p/a.ts', 'saved', { create: true });
    expect(api.saveFileForPanel).toHaveBeenCalledWith('/p/a.ts', 'saved', { create: true });
    options.onPopOut();
    options.onClose();
    expect(tabs.openInWindow).toHaveBeenCalledWith(tab);
    expect(tabs.close).toHaveBeenCalledWith(tab);
  });

  test('Go to Definition from a viewer opens the other file in a tab of its own, in the session of the viewer', async () => {
    ready();
    const { tabs, tab } = await shownFile();
    const created = tabs.options.createPanel(document.createElement('div'), tab, {});
    await unchecked<{ openFile(p: string, at?: object): Promise<unknown> }>(created.options).openFile('/p/b.ts', { line: 4 });
    expect(api.readFileForPanel).toHaveBeenCalledWith('/p/b.ts');
    expect(tabs.find('/p/b.ts')).not.toBeNull();
  });

  test("a tab picked is read and shown; the project of a tab is the page's; its root is the page's or the session's", async () => {
    ready();
    const { tabs, tab } = await shownFile();
    await tabs.options.onSelect(tab);
    expect(tabs.activate).toHaveBeenLastCalledWith(tab);
    expect(tabs.options.projectName(tab)).toBe('a.ts');
    const rootFor = tabs.options.rootFor;
    panelPage.editorProjectRoot.mockReturnValueOnce({ root: '/other' });
    expect(rootFor(tab)).toBe('/other');
    expect(rootFor(tab)).toBe('/p');
    world.sessions.set('s1', {});
    expect(rootFor(tab)).toBeNull();
  });

  test('"Reveal in Explorer" is the session\'s browser for a file of its folder, else the project\'s Files tab', async () => {
    ready();
    const { tabs, tab } = await shownFile('/p/src/a.ts');
    const treeReveal = tabs.options.treeReveal;
    const reveal = must(treeReveal(tab));
    world.sessions.set('s1', { projectPath: '/elsewhere' });
    const toProject = vi.fn();
    panelPage.projectTreeReveal.mockReturnValueOnce(toProject);
    expect(treeReveal(tab)).toBe(toProject);
    expect(typeof reveal).toBe('function');
  });

  test('revealing opens the browser at the file: its folders open, read, and the row is brought in sight', async () => {
    ready();
    api.listProjectDirectory.mockImplementation((_root, relativePath) =>
      Promise.resolve({
        ok: true,
        entries: relativePath === '' ? [{ name: 'src', relativePath: 'src', type: 'directory' }] : [{ name: 'a.ts', relativePath: 'src/a.ts', type: 'file', viewable: true }],
      }),
    );
    const { tabs, tab } = await shownFile('/p/src/a.ts');
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const reveal = must(tabs.options.treeReveal(tab));
    reveal();
    await settle();
    await settle();
    expect(tabs.select).toHaveBeenCalledWith(tab);
    expect(panel.getSessionState('s1').explorerVisible).toBe(true);
    expect(api.listProjectDirectory).toHaveBeenCalledWith('/p', 'src');
    expect(scroll).toHaveBeenCalledWith({ block: 'center' });
    expect(q('[data-path="src/a.ts"]')).toHaveClass('selected');
    // The folders on the way that were read are not read again; a browser that is open stays open.
    reveal();
    await settle();
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(2);
    expect(panel.getSessionState('s1').explorerVisible).toBe(true);
  });

  test('on Windows the folders of a path are spelled with a backslash', async () => {
    ready();
    api.platform = 'win32';
    const { tabs, tab } = await shownFile('/p/src/deep/a.ts');
    must(tabs.options.treeReveal(tab))();
    await settle();
    expect(panel.getSessionState('s1').selectedPath).toBe('src\\deep\\a.ts');
    expect(panel.getSessionState('s1').expandedPaths).toEqual(new Set(['src', 'src\\deep']));
  });

  test("revealing for a session that left, or a file that sits in the project's root, goes no further", async () => {
    ready();
    const { tabs, tab } = await shownFile('/p/a.ts');
    const reveal = must(tabs.options.treeReveal(tab));
    panel.switchPanel('s2');
    reveal();
    await settle();
    expect(panel.getSessionState('s1').explorerVisible).toBe(false);
    panel.switchPanel('s1');
    reveal();
    await settle();
    expect(panel.getSessionState('s1').selectedPath).toBe('a.ts');
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(1);
  });

  test('a tab activated is the file shown, and the browser marks it; a diff in front stays; no tab changes nothing', async () => {
    ready();
    const { tabs, tab } = await shownFile('/p/src/a.ts');
    const onActivate = tabs.options.onActivate;
    onActivate(null);
    panel.getSessionState('s1').explorerVisible = true;
    onActivate(tab);
    expect(panel.getSessionState('s1').selectedPath).toBe('src/a.ts');
    onActivate(tab);
    const other = must(tabs.add('/outside/b.ts'));
    onActivate(other);
    expect(panel.getSessionState('s1').currentTab).toEqual({ type: 'file', filePath: '/outside/b.ts' });
    expect(panel.getSessionState('s1').selectedPath).toBe('src/a.ts');
    panel.getSessionState('s1').projectPath = '';
    onActivate(tab);
    panel.openDiffTab('s1', 'd1', { oldFilePath: '/p/x.ts', oldContent: 'a', newContent: 'b' });
    onActivate(other);
    expect(panel.getSessionState('s1').currentTab?.type).toBe('diff');
  });

  test('a tab removed that the browser had selected clears the selection; any other leaves it', async () => {
    ready();
    const { tabs, tab } = await shownFile('/p/src/a.ts');
    const state = panel.getSessionState('s1');
    state.selectedPath = 'src/a.ts';
    const onRemove = tabs.options.onRemove;
    onRemove(must(tabs.add('/p/other.ts')));
    expect(state.selectedPath).toBe('src/a.ts');
    onRemove(tab);
    expect(state.selectedPath).toBe('');
    onRemove(tab);
    expect(state.selectedPath).toBe('');
  });

  test('the last tab closed closes the panel, unless a diff is in front', async () => {
    ready();
    const { tabs, tab } = await shownFile('/p/a.ts');
    const onEmpty = tabs.options.onEmpty;
    panel.openDiffTab('s1', 'd1', { oldFilePath: '/p/x.ts', oldContent: 'a', newContent: 'b' });
    onEmpty();
    expect(panel.getSessionState('s1').currentTab?.type).toBe('diff');
    panel.closeAllDiffs('s1');
    tabs.remove(tab);
    expect(panel.getSessionState('s1').currentTab).toBeNull();
    expect(q('#file-panel')).not.toHaveClass('open');
  });
});

describe("reading a tab's file", () => {
  test('a tab shown is read when it was not, and activated once it is loaded', async () => {
    ready();
    panel.openFileTab('s1', { filePath: '/p/a.ts', content: 'x' });
    const tabs = tabsOf();
    await settle();
    const tab = must(tabs.add('/p/b.ts'));
    api.readFileForPanel.mockResolvedValueOnce({ ok: true, content: 'from disk' });
    await tabs.options.onSelect(tab);
    expect(tabs.fill).toHaveBeenLastCalledWith(tab, 'from disk', { ok: true, content: 'from disk', filePath: '/p/b.ts' });
    expect(tabs.activate).toHaveBeenLastCalledWith(tab);
  });

  test('two picks at once read the file once', async () => {
    ready();
    const { tabs } = await shownFile();
    const tab = must(tabs.add('/p/b.ts'));
    const onSelect = tabs.options.onSelect;
    await Promise.all([onSelect(tab), onSelect(tab)]);
    expect(api.readFileForPanel.mock.calls.filter((call) => call[0] === '/p/b.ts')).toHaveLength(1);
  });

  test('a file that cannot be read has its tab taken away and says why; a quiet read says nothing', async () => {
    ready();
    const { tabs } = await shownFile();
    const onSelect = tabs.options.onSelect;
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Too big' });
    await onSelect(must(tabs.add('/p/big.bin')));
    expect(alertOnTarget).toHaveBeenLastCalledWith('Too big');
    expect(tabs.find('/p/big.bin')).toBeNull();
    api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    await onSelect(must(tabs.add('/p/none.bin')));
    expect(alertOnTarget).toHaveBeenLastCalledWith('Unable to open the file.');
    api.readFileForPanel.mockRejectedValueOnce(new Error('EIO'));
    await onSelect(must(tabs.add('/p/io.bin')));
    expect(alertOnTarget).toHaveBeenLastCalledWith('EIO');
    expect(alertOnTarget).toHaveBeenCalledTimes(3);
  });

  test('unsaved text of a file that is gone is shown to be saved again', async () => {
    ready();
    const { tabs } = await shownFile();
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Gone' });
    api.getDraft.mockReturnValueOnce({ base: 'kept text' });
    const tab = must(tabs.add('/p/gone.md'));
    await tabs.options.onSelect(tab);
    expect(tabs.fill).toHaveBeenLastCalledWith(tab, 'kept text', { missing: true });
    expect(alertOnTarget).not.toHaveBeenCalled();
  });

  test('a page whose api has no drafts reads a lost file as having none', async () => {
    ready();
    const { tabs } = await shownFile();
    Reflect.deleteProperty(api, 'getDraft');
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Gone' });
    await tabs.options.onSelect(must(tabs.add('/p/gone.md')));
    expect(alertOnTarget).toHaveBeenLastCalledWith('Gone');
  });

  test('a tab closed or filled while its file was read is left alone; a newer file from the CLI wins', async () => {
    ready();
    const { tabs } = await shownFile();
    const onSelect = tabs.options.onSelect;
    let late: (value: PanelFileData) => void = () => {};
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const gone = must(tabs.add('/p/closing.ts'));
    const reading = onSelect(gone);
    tabs.remove(gone);
    late({ ok: true, content: 'late' });
    await reading;
    expect(tabs.fill).not.toHaveBeenCalledWith(gone, 'late', expect.anything());
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const raced = must(tabs.add('/p/raced.ts'));
    const second = onSelect(raced);
    await settle();
    raced.pending = { content: 'from the CLI' };
    late({ ok: true, content: 'from disk' });
    await second;
    expect(tabs.fill).toHaveBeenLastCalledWith(raced, 'from the CLI', { content: 'from the CLI', filePath: '/p/raced.ts' });
  });

  test('another file asked for while this one was read keeps the front; a diff in front is not replaced by the file', async () => {
    ready();
    const { tabs } = await shownFile();
    const onSelect = tabs.options.onSelect;
    let late: (value: PanelFileData) => void = () => {};
    api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const slow = must(tabs.add('/p/slow.ts'));
    const reading = onSelect(slow);
    panel.getSessionState('s1').currentTab = { type: 'file', filePath: '/p/a.ts' };
    late({ ok: true, content: 'slow' });
    await reading;
    expect(tabs.activate).not.toHaveBeenCalledWith(slow);
    panel.openDiffTab('s1', 'd1', { oldFilePath: '/p/x.ts', oldContent: 'a', newContent: 'b' });
    const third = must(tabs.add('/p/third.ts'));
    await onSelect(third);
    expect(panel.getSessionState('s1').currentTab?.type).toBe('diff');
    expect(tabs.activate).toHaveBeenLastCalledWith(third);
  });
});

describe('showing a file tab', () => {
  test('a tab not loaded is read quietly; one loaded but not in front is activated; one in front is measured again', async () => {
    ready();
    const { tabs, tab } = await shownFile();
    api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Gone' });
    tabs.add('/p/b.ts');
    panel.getSessionState('s1').currentTab = { type: 'file', filePath: '/p/b.ts' };
    panel.switchPanel('s1');
    await settle();
    expect(alertOnTarget).not.toHaveBeenCalled();
    expect(tabs.find('/p/b.ts')).toBeNull();
    panel.getSessionState('s1').currentTab = { type: 'file', filePath: '/p/a.ts' };
    tabs.active = null;
    panel.switchPanel('s1');
    expect(tabs.activate).toHaveBeenLastCalledWith(tab);
    tabs.active = tab;
    panel.switchPanel('s1');
    expect(must(tab.panel).editorView.requestMeasure).toHaveBeenCalled();
    tab.panel = null;
    panel.switchPanel('s1');
    panel.getSessionState('s1').currentTab = { type: 'file', filePath: '/p/unknown.ts' };
    panel.switchPanel('s1');
    expect(viewers.length).toBeGreaterThan(0);
  });
});
