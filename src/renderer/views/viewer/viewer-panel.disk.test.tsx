// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts) and the disk: a file renamed, changed on disk, changed on disk while there are
// unsaved changes (Reload, Keep Mine, Compare), watched, and the panel emptied or disposed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { must, nth } from '../../../../testing/test-dom';
import { IMAGE, editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelOptions, PanelWorld } from './viewer-panel.scenarios';
import type { ViewerPanel } from './viewer-panel';

let world: PanelWorld;

beforeEach(() => {
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  removePanelWorld();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function opened(options: PanelOptions = {}, name = 'a.txt', text = 'disk'): ViewerPanel {
  const panel = makePanel(options);
  panel.open(name, `/repo/${name}`, text);
  return panel;
}

const click = (panel: ViewerPanel, action: string): void => {
  must(panel.conflictEl.querySelector<HTMLElement>(`[data-act="${action}"]`)).click();
};

describe('watching the file', () => {
  test('watches the file shown, and the next one in its place', () => {
    const panel = opened();
    expect(world.api.watchFile).toHaveBeenLastCalledWith('/repo/a.txt');
    panel.open('b.txt', '/repo/b.txt', 'b');
    expect(world.api.unwatchFile).toHaveBeenCalledWith('/repo/a.txt');
    expect(world.api.watchFile).toHaveBeenLastCalledWith('/repo/b.txt');
    panel.destroy();
    expect(world.api.unwatchFile).toHaveBeenLastCalledWith('/repo/b.txt');
  });

  test('watches nothing without a file or in a window that cannot, and lets go of nothing it did not watch', () => {
    const none = makePanel();
    none._watchFile('');
    none._unwatchFile();
    expect(world.api.watchFile).not.toHaveBeenCalled();
    Object.assign(world.api, { watchFile: undefined, unwatchFile: undefined });
    const panel = opened();
    panel.destroy();
    expect(panel._watchedPath).toBeNull();
  });

  test('ignores a change of another file, and one it made itself while saving', () => {
    const panel = opened();
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'new' });
    panel._onFileChanged('/repo/other.txt');
    panel._saving = true;
    panel._onFileChanged('/repo/a.txt');
    expect(world.api.readFileForPanel).not.toHaveBeenCalled();
  });
});

describe('a change on disk', () => {
  test('is taken into the editor when there are no unsaved changes, keeping the file clean', async () => {
    const panel = opened({ storageKey: 'md' }, 'a.md', '# old');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: '# new' });
    panel._togglePreview();
    await panel._reloadFromDisk();
    expect([editorOf(panel).text, panel.isDirty(), panel._savedContent]).toEqual(['# new', false, '# new']);
    expect(panel.previewEl.innerHTML).toContain('new');
  });

  test('is ignored when it is what the editor already has, which also settles the draft', async () => {
    const panel = opened();
    editorOf(panel).type('same');
    panel._flushDraft();
    panel._showConflict('x');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'same' });
    await panel._reloadFromDisk();
    expect([panel.isDirty(), panel.conflictEl.hidden, panel._savedContent]).toEqual([false, true, 'same']);
    expect(world.api.removeDraft).toHaveBeenCalledTimes(1);
  });

  test('is never put over unsaved changes: the panel asks', async () => {
    const panel = opened();
    editorOf(panel).type('mine');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'theirs' });
    await panel._reloadFromDisk();
    expect(editorOf(panel).text).toBe('mine');
    expect(panel.conflictEl.hidden).toBe(false);
    expect(panel.conflictEl.textContent).toContain('This file changed on disk, and you have unsaved changes.');
    expect(panel._diskContent).toBe('theirs');
  });

  test('brings back a file that was gone', async () => {
    const panel = makePanel();
    panel.open('gone.txt', '/repo/gone.txt', 'was', { missing: true });
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'was' });
    await panel._reloadFromDisk();
    expect([panel._missing, panel.noticeEl.hidden]).toEqual([false, true]);
  });

  test('is not read for a panel without a file, a window that cannot read, or a read that failed or came late', async () => {
    const empty = makePanel();
    await empty._reloadFromDisk();
    expect(world.api.readFileForPanel).not.toHaveBeenCalled();
    const panel = opened();
    world.api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    await panel._reloadFromDisk();
    expect(editorOf(panel).text).toBe('disk');
    let answer: (value: unknown) => void = () => {};
    world.api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const late = panel._reloadFromDisk();
    panel.destroy();
    answer({ ok: true, content: 'late' });
    await late;
    expect(panel.editorView).toBeNull();
    Object.assign(world.api, { readFileForPanel: undefined });
    await opened()._reloadFromDisk();
  });

  test('reads a media file again as a new file', async () => {
    const panel = makePanel();
    panel.open('Image', '/repo/pic.png', undefined, IMAGE);
    world.api.readFileForPanel.mockResolvedValue({ ...IMAGE, base64: 'AwQF' });
    await panel._reloadFromDisk();
    expect(world.objectUrls).toEqual(['blob:1', 'blob:2']);
  });
});

describe('the conflict bar', () => {
  test('Reload takes the file as it is on disk', () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel._showConflict('theirs');
    click(panel, 'reload');
    expect([editorOf(panel).text, panel.isDirty(), panel.conflictEl.hidden]).toEqual(['theirs', false, true]);
  });

  test('Keep Mine keeps the text, and the edits now start from the disk', () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel._showConflict('theirs');
    click(panel, 'keep');
    expect([editorOf(panel).text, panel._base, panel.conflictEl.hidden]).toEqual(['mine', 'theirs', true]);
    expect(world.api.setDraft).toHaveBeenLastCalledWith('/repo/a.txt', { content: 'mine', base: 'theirs' });
  });

  test('Compare shows the disk next to the text, and Back to Editor brings the editor back', () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel._showConflict('theirs');
    click(panel, 'compare');
    expect(world.merges).toHaveLength(1);
    expect([nth(world.merges, 0).disk, nth(world.merges, 0).text, nth(world.merges, 0).filePath]).toEqual(['theirs', 'mine', '/repo/a.txt']);
    expect(panel._ui.editorHidden).toBe(true);
    expect(panel.conflictEl.textContent).toContain('Red is the file on disk, green your unsaved changes.');
    expect(panel.conflictEl.querySelector('[data-act="compare"]')?.textContent).toBe('Back to Editor');
    click(panel, 'compare');
    expect(nth(world.merges, 0).destroyed).toBe(true);
    expect([panel._ui.editorHidden, panel._ui.compareHost, panel._ui.comparing]).toEqual([false, false, false]);
  });

  test('Compare leaves a preview for the editor, and does nothing in a page without the compare viewer', () => {
    const panel = opened({ storageKey: 'md' }, 'a.md', '# a');
    panel._togglePreview();
    editorOf(panel).type('# mine');
    panel._showConflict('# theirs');
    click(panel, 'compare');
    expect(panel.previewMode).toBe(false);
    click(panel, 'compare');
    world.without('createUnifiedMergeViewer');
    click(panel, 'compare');
    expect(panel._compareView).toBeNull();
  });

  test('is drawn again with the comparison when the disk changes again meanwhile', () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel._showConflict('theirs');
    click(panel, 'compare');
    panel._showConflict('theirs again');
    expect(world.merges.map((merge) => [merge.disk, merge.destroyed])).toEqual([
      ['theirs', true],
      ['theirs again', false],
    ]);
    expect(panel._ui.bars).toEqual(['conflict']);
    panel._showConflict('and again');
    expect(panel._ui.bars).toEqual(['conflict']);
  });

  test('puts a notice above or under the conflict bar, the last made first', () => {
    const panel = opened();
    panel._showNotice('first');
    panel._showConflict('x');
    expect(panel._ui.bars).toEqual(['conflict', 'notice']);
    panel._showNotice('second');
    expect(panel._ui.bars).toEqual(['conflict', 'notice']);
    expect(panel.noticeEl.textContent).toBe('second');
  });

  test('compares an empty file on disk as an empty text', () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel._showConflict('');
    click(panel, 'compare');
    expect(nth(world.merges, 0).disk).toBe('');
  });

  test('a clicked part that is no action does nothing', () => {
    const panel = opened();
    panel._showConflict('x');
    panel.conflictEl.click();
    must(panel.conflictEl.querySelector('.viewer-conflict-text')).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(panel.conflictEl.hidden).toBe(false);
    panel._closeCompare();
    expect(panel._ui.editorHidden).toBe(false);
  });

  test('keeps the editor hidden when closing the compare of a preview or of a media file', () => {
    const panel = opened({ storageKey: 'md' }, 'a.md', '# a');
    editorOf(panel).type('# mine');
    panel._showConflict('# theirs');
    click(panel, 'compare');
    panel._togglePreview();
    panel._closeCompare();
    expect(panel._ui.editorHidden).toBe(true);
    const media = makePanel();
    media.open('Image', '/pic.png', undefined, IMAGE);
    media._compareView = { destroy: () => {} };
    media._closeCompare();
    expect(media._ui.editorHidden).toBe(true);
  });
});

describe('a file renamed while the answer is awaited', () => {
  test('is dropped when the panel moved on', async () => {
    const panel = opened();
    let answer: (value: unknown) => void = () => {};
    world.api.readFileForPanel.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const pending = panel.relocate('new.txt', '/repo/new.txt');
    panel.destroy();
    answer({ ok: true, content: 'late' });
    expect(await pending).toBeNull();
    expect(panel.filePath).toBe('');
  });
});

describe('a file renamed', () => {
  test('keeps the text typed under the new name, and writes the draft again', async () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel._flushDraft();
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'disk' });
    const result = await panel.relocate('new.txt', '/repo/new.txt');
    expect(result).toEqual({ ok: true, content: 'disk' });
    expect([panel.filePath, editorOf(panel).text, panel.isDirty(), panel._savedContent]).toEqual(['/repo/new.txt', 'mine', true, 'disk']);
    expect(world.api.watchFile).toHaveBeenLastCalledWith('/repo/new.txt');
    expect(world.api.setDraft).toHaveBeenLastCalledWith('/repo/new.txt', { content: 'mine', base: 'disk' });
  });

  test('is just a new name for a clean file, which is read as it is now', async () => {
    const panel = opened();
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'new disk' });
    await panel.relocate('new.txt', '/repo/new.txt');
    expect([editorOf(panel).text, panel.isDirty(), panel.toolbar.titleEl.textContent]).toEqual(['disk', false, 'new.txt']);
    expect(world.api.setDraft).not.toHaveBeenCalled();
  });

  test('keeps watching the new name when the file cannot be read, and tolerates a read that throws', async () => {
    const panel = opened();
    world.api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    expect(await panel.relocate('new.txt', '/repo/new.txt')).toEqual({ ok: false });
    expect(world.api.watchFile).toHaveBeenLastCalledWith('/repo/new.txt');
    world.api.readFileForPanel.mockRejectedValueOnce(new Error('gone'));
    expect(await panel.relocate('newer.txt', '/repo/newer.txt')).toBeUndefined();
    expect(panel.filePath).toBe('/repo/newer.txt');
  });

  test('is read as a text file for an editable buffer, even when the new extension is a picture', async () => {
    const panel = opened();
    world.api.readFileForPanel.mockResolvedValue(IMAGE);
    await panel.relocate('new.png', '/repo/new.png');
    expect([panel.previewType, panel.getContent()]).toEqual(['text', 'disk']);
  });

  test('of a file that has no editor is shown as its new kind', async () => {
    const panel = makePanel();
    panel.open('Image', '/repo/pic.png', undefined, IMAGE);
    world.api.readFileForPanel.mockResolvedValue({ ...IMAGE, previewType: 'image' });
    await panel.relocate('pic2.png', '/repo/pic2.png');
    expect(panel.previewType).toBe('image');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'text now' });
    const gone = makePanel();
    gone.open('Image', '/repo/pic.png', undefined, IMAGE);
    await gone.relocate('a.txt', '/repo/a.txt');
    expect(editorOf(gone).text).toBe('text now');
  });
});

describe('putting disk text in a panel without an editor', () => {
  test('changes nothing', () => {
    const panel = makePanel();
    panel._applyDiskContent('x');
    expect(panel.getContent()).toBe('');
  });
});

describe('emptying the panel', () => {
  test('keeps unsaved text in its draft, or drops it with the file, and forgets the file', () => {
    const panel = opened();
    editorOf(panel).type('mine');
    panel.destroy();
    expect(world.api.setDraft).toHaveBeenCalledTimes(1);
    expect([panel.filePath, panel.editorView, panel._savedContent, panel.previewMode, panel.isDirty()]).toEqual(['', null, null, false, false]);
    const gone = opened({}, 'b.txt');
    editorOf(gone).type('mine');
    gone._flushDraft();
    world.api.setDraft.mockClear();
    gone.destroy({ discard: true });
    expect(world.api.setDraft).not.toHaveBeenCalled();
    expect(world.api.removeDraft).toHaveBeenCalled();
  });

  test('is for good when disposed: it stops following the window, and other panels forget it', async () => {
    const mod = await import('./viewer-panel');
    const panel = opened();
    expect(mod.viewerPanels.has(panel)).toBe(true);
    panel.dispose({ discard: true });
    expect(mod.viewerPanels.has(panel)).toBe(false);
    expect(mod.lastViewerPanel).not.toBe(panel);
    const last = opened();
    last.container.dispatchEvent(new Event('focusin'));
    expect(mod.lastViewerPanel).toBe(last);
    last.dispose();
    expect(mod.lastViewerPanel).toBeNull();
  });

  test('can be disposed in a window without removeEventListener', () => {
    const panel = opened();
    const original = window.removeEventListener;
    Object.defineProperty(window, 'removeEventListener', { configurable: true, value: undefined });
    panel.dispose();
    Object.defineProperty(window, 'removeEventListener', { configurable: true, value: original });
    expect(panel.filePath).toBe('');
  });
});
