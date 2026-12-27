// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), unsaved text: the draft kept while typing, put back after a restart, shared
// with the other panels of a file, the autosave, the question before leaving, saving, and the marks of changed lines.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelOptions, PanelWorld } from './viewer-panel.scenarios';
import type { ViewerPanel } from './viewer-panel';
import { nth } from '../../../../testing/test-dom';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

let world: PanelWorld;

beforeEach(() => {
  // A save's button flashes and ends on a timer: left for later, it draws after the test's page is gone (window is not
  // defined). The cases that step the clock themselves install their own.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  removePanelWorld();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function opened(options: PanelOptions = {}, name = 'a.txt', text = 'disk'): ViewerPanel {
  const panel = makePanel(options);
  panel.open(name, `/repo/${name}`, text);
  return panel;
}

describe('the draft while typing', () => {
  test('is written a moment after the typing pauses, with the text the edits started from', () => {
    vi.useFakeTimers();
    const panel = opened();
    editorOf(panel).type('typed');
    expect(world.api.setDraft).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(world.api.setDraft).toHaveBeenCalledWith('/repo/a.txt', { content: 'typed', base: 'disk' });
    vi.advanceTimersByTime(1000);
    expect(world.api.setDraft).toHaveBeenCalledTimes(1);
  });

  test('is written at the latest two seconds after the first edit, however long the typing goes on', () => {
    vi.useFakeTimers();
    const panel = opened();
    for (let at = 0; at < 2200; at += 250) {
      editorOf(panel).type(`typed ${at}`);
      vi.advanceTimersByTime(250);
    }
    expect(world.api.setDraft).toHaveBeenCalled();
    const first = unchecked<{ content: string }>(nth(callsOf(world.api.setDraft), 0)[1]);
    expect(first.content).toMatch(/^typed (1500|1750|2000)$/);
  });

  test('is not written for a file that is not saved by this panel, a media file or text put in by a draft', () => {
    vi.useFakeTimers();
    const bare = opened({ noSave: true });
    editorOf(bare).type('typed');
    const media = makePanel();
    media.open('Image', '/pic.png', undefined, { previewType: 'image', base64: 'AAEC' });
    expect(media._draftsOn()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(world.api.setDraft).not.toHaveBeenCalled();
    Object.assign(world.api, { setDraft: undefined });
    expect(opened()._draftsOn()).toBe(false);
  });

  test('is dropped when the text is back to what is on disk', () => {
    const panel = opened();
    editorOf(panel).type('typed');
    expect(panel._flushDraft()).toBe(true);
    editorOf(panel).type('disk');
    expect(panel._flushDraft()).toBe(true);
    expect(world.api.removeDraft).toHaveBeenCalledWith('/repo/a.txt', { filePath: '/repo/a.txt', state: 'clean', content: 'disk' });
    world.api.removeDraft.mockClear();
    expect(panel._flushDraft()).toBe(true);
    expect(world.api.removeDraft).not.toHaveBeenCalled();
  });

  test('is not written twice for the same text, and says so when it cannot be kept', () => {
    const panel = opened();
    editorOf(panel).type('typed');
    panel._flushDraft();
    panel._flushDraft();
    expect(world.api.setDraft).toHaveBeenCalledTimes(1);
    world.api.setDraft.mockReturnValueOnce({ ok: false, error: 'disk full' });
    editorOf(panel).type('typed more');
    expect(panel._flushDraft()).toBe(false);
    expect(panel.noticeEl.textContent).toBe('Axiboard could not keep a copy of your unsaved changes (disk full). Save the file.');
    world.api.setDraft.mockReturnValueOnce(undefined);
    expect(panel._flushDraft()).toBe(false);
    expect(panel.noticeEl.textContent).toContain('(unknown error)');
    expect(panel._flushDraft()).toBe(true);
    expect(panel.noticeEl.hidden).toBe(true);
  });

  test('keeps the notice of a file that is gone when the draft is written', () => {
    const panel = makePanel();
    panel.open('gone.txt', '/repo/gone.txt', 'was', { missing: true });
    editorOf(panel).type('typed');
    panel._flushDraft();
    expect(panel.noticeEl.hidden).toBe(false);
  });

  test("stops after Don't Save until something more is typed", () => {
    const panel = opened();
    editorOf(panel).type('typed');
    panel._flushDraft();
    panel.discardDraft();
    expect(world.api.removeDraft).toHaveBeenCalledTimes(1);
    expect(panel._flushDraft()).toBe(true);
    expect(world.api.setDraft).toHaveBeenCalledTimes(1);
    editorOf(panel).type('typed again');
    expect(panel._flushDraft()).toBe(true);
    expect(world.api.setDraft).toHaveBeenCalledTimes(2);
  });
});

describe('the draft after a restart', () => {
  test('is put back in the editor, and the file counts as changed', () => {
    world.api.getDraft.mockReturnValue({ content: 'from the draft', base: 'disk' });
    const panel = opened();
    expect(editorOf(panel).text).toBe('from the draft');
    expect(panel.isDirty()).toBe(true);
    expect(panel._draftStored).toBe(true);
    expect(panel._base).toBe('disk');
    expect(world.api.setDraft).not.toHaveBeenCalled();
  });

  test('is dropped when it is what is on disk, and is not looked for when the file has none', () => {
    world.api.getDraft.mockReturnValueOnce({ content: 'disk', base: 'disk' });
    const same = opened();
    expect(world.api.removeDraft).toHaveBeenCalledTimes(1);
    expect(same.isDirty()).toBe(false);
    world.api.getDraft.mockReturnValueOnce({ content: 5 });
    expect(opened().isDirty()).toBe(false);
    world.api.getDraft.mockReturnValueOnce(undefined);
    expect(opened().isDirty()).toBe(false);
  });

  test('asks what to do when the file moved on since the edits began', () => {
    world.api.getDraft.mockReturnValue({ content: 'edited', base: 'older disk' });
    const panel = opened();
    expect(panel.conflictEl.hidden).toBe(false);
    expect(panel._diskContent).toBe('disk');
    world.api.getDraft.mockReturnValue({ content: 'edited' });
    const noBase = opened({}, 'b.txt');
    expect(noBase._base).toBe('disk');
    expect(noBase._ui.bars).toEqual([]);
  });

  test('of a file that is gone is shown without asking, and an autosaving panel saves it', () => {
    vi.useFakeTimers();
    world.api.getDraft.mockReturnValue({ content: 'edited', base: 'what it was' });
    const gone = makePanel();
    gone.open('gone.txt', '/repo/gone.txt', 'older', { missing: true });
    expect(gone._ui.bars).toEqual(['notice']);
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    opened({ autosaveMs: 100, onSave });
    vi.advanceTimersByTime(100);
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'edited');
  });

  test('is not put back over a file reopened with text of its own (a save that changed it)', () => {
    world.api.getDraft.mockReturnValue({ content: 'old draft', base: 'disk' });
    const panel = makePanel();
    panel.open('a.txt', '/repo/a.txt', 'saved text', { fresh: true });
    expect(editorOf(panel).text).toBe('saved text');
  });
});

describe('the drafts of the other panels of a file', () => {
  test('are followed: the typed text, the base and the dirt', () => {
    const panel = opened();
    panel._draftChangedElsewhere({ filePath: '/repo/a.txt', state: 'dirty', content: 'theirs', base: 'disk2' });
    expect([editorOf(panel).text, panel._draftStored, panel._draftContent, panel._base, panel.isDirty()]).toEqual(['theirs', true, 'theirs', 'disk2', true]);
    expect(world.api.setDraft).not.toHaveBeenCalled();
    panel._draftChangedElsewhere({ filePath: '/repo/a.txt', state: 'dirty', content: 'theirs again' });
    expect(panel._base).toBe('disk2');
  });

  test('are followed when dropped: what they saved is what is on disk now', () => {
    const panel = opened();
    panel._showNotice('x');
    panel._showConflict('y');
    panel._missing = true;
    panel._draftChangedElsewhere({ filePath: '/repo/a.txt', state: 'clean', content: 'saved elsewhere' });
    expect([panel._savedContent, panel._base, panel._missing, panel._draftStored, panel.isDirty()]).toEqual(['saved elsewhere', 'saved elsewhere', false, false, false]);
    expect([panel.noticeEl.hidden, panel.conflictEl.hidden]).toEqual([true, true]);
  });

  test('draw the preview again, and are ignored for another file, no text or a panel that keeps no drafts', () => {
    const panel = opened({ storageKey: 'md' }, 'a.md', '# a');
    panel._togglePreview();
    panel._draftChangedElsewhere({ filePath: '/repo/a.md', state: 'dirty', content: '# changed' });
    expect(panel.previewEl.innerHTML).toContain('changed');
    const before = editorOf(panel).text;
    panel._draftChangedElsewhere({ filePath: '/other', state: 'dirty', content: 'x' });
    panel._draftChangedElsewhere({ filePath: '/repo/a.md', state: 'dirty', content: null });
    panel._draftChangedElsewhere();
    expect(editorOf(panel).text).toBe(before);
    const bare = opened({ noSave: true });
    bare._draftChangedElsewhere({ filePath: '/repo/a.txt', state: 'dirty', content: 'x' });
    expect(editorOf(bare).text).toBe('disk');
  });
});

describe('autosave', () => {
  test('saves quietly once the typing has stopped, and not a file that is clean again', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = opened({ autosaveMs: 1000, onSave });
    editorOf(panel).type('one');
    vi.advanceTimersByTime(900);
    editorOf(panel).type('two');
    vi.advanceTimersByTime(900);
    expect(onSave).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'two');
    editorOf(panel).type('three');
    editorOf(panel).type('two');
    await vi.advanceTimersByTimeAsync(2000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  test('does not flash the Save button for an autosave', async () => {
    vi.useFakeTimers();
    const panel = opened({ autosaveMs: 100 });
    editorOf(panel).type('one');
    await vi.advanceTimersByTimeAsync(100);
    expect(panel.toolbar.saveBtn?.style.color).toBe('');
  });

  test('flushes what is typed when asked, and has nothing to save for a clean file', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = opened({ autosaveMs: 5000, onSave });
    await panel.flush();
    expect(onSave).not.toHaveBeenCalled();
    editorOf(panel).type('one');
    await panel.flush();
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'one');
  });
});

describe('leaving a file', () => {
  test('is allowed when nothing is unsaved, and saves first for an autosaving panel', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = opened({ autosaveMs: 5000, onSave });
    expect(await panel.confirmLeave()).toBe(true);
    editorOf(panel).type('one');
    expect(await panel.confirmLeave()).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  test("asks Save, Don't Save or Cancel, and goes on only with the first two", async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('cancel');
    expect(await panel.confirmLeave()).toBe(false);
    expect(world.api.confirmUnsavedChanges).toHaveBeenCalledWith('a.txt');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('save');
    expect(await panel.confirmLeave()).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
    editorOf(panel).type('two');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('discard');
    expect(await panel.confirmLeave()).toBe(true);
    expect(panel._discarded).toBe(true);
  });

  test('stays when the save did not write the file, and goes without a question where there is none to ask', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: false });
    const panel = opened({ onSave });
    panel.toolbar.setTitle('Named');
    editorOf(panel).type('one');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('save');
    expect(await panel.confirmLeave()).toBe(false);
    expect(world.api.confirmUnsavedChanges).toHaveBeenLastCalledWith('Named');
    panel.toolbar.setTitle('');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('cancel');
    await panel.confirmLeave();
    expect(world.api.confirmUnsavedChanges).toHaveBeenLastCalledWith('a.txt');
    Object.assign(world.api, { confirmUnsavedChanges: undefined });
    expect(await panel.confirmLeave()).toBe(true);
    const readOnly = opened({ noSave: true });
    editorOf(readOnly).type('x');
    expect(await readOnly.confirmLeave()).toBe(true);
  });
});

describe('saving', () => {
  test('writes the text, says it is saved, and has the marks of changed lines measured from the save', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    await panel._save();
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'one');
    expect([panel._savedContent, panel._base, panel._savedMarkBase, panel.isDirty()]).toEqual(['one', 'one', 'one', false]);
    expect(panel.toolbar.saveBtn?.style.color).not.toBe('');
    await vi.waitFor(() => {
      expect(world.baseCalls.at(-1)?.[1]).toBe('one');
    });
  });

  test('writes the file again when it was gone, and then it is not gone', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave });
    panel.open('gone.txt', '/repo/gone.txt', 'was', { missing: true });
    await panel._save({ quiet: true });
    expect(onSave).toHaveBeenCalledWith('/repo/gone.txt', 'was', { create: true });
    expect(panel._missing).toBe(false);
    expect(panel.noticeEl.hidden).toBe(true);
  });

  test('leaves the text unsaved when the host says it failed or says nothing', async () => {
    const onSave = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(undefined);
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    await panel._save();
    await panel._save();
    expect(panel.isDirty()).toBe(true);
    expect(world.api.removeDraft).not.toHaveBeenCalled();
  });

  test('treats an answer that does not say ok false as a save, and keeps the saving flag for half a second', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue({});
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    await panel._save({ quiet: true });
    expect(panel._saving).toBe(true);
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'x' });
    panel._onFileChanged('/repo/a.txt');
    expect(world.api.readFileForPanel).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(panel._saving).toBe(false);
  });

  test('saves a file that was changed meanwhile without taking the new file for the saved one', async () => {
    let finish: (value: { ok: boolean }) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          finish = resolve;
        }),
    );
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    panel._flushDraft();
    const saving = panel._save({ quiet: true });
    panel.open('b.txt', '/repo/b.txt', 'other');
    finish({ ok: true });
    await saving;
    expect(panel.filePath).toBe('/repo/b.txt');
    expect(panel._savedContent).toBe('other');
    expect(world.api.removeDraft).toHaveBeenCalledWith('/repo/a.txt');
  });

  test('keeps the text typed while saving as a draft, and does not save a panel without a file or a save', async () => {
    let finish: (value: { ok: boolean }) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          finish = resolve;
        }),
    );
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    panel._flushDraft();
    const saving = panel._save({ quiet: true });
    editorOf(panel).type('two');
    finish({ ok: true });
    await saving;
    expect(panel._draftStored).toBe(true);
    expect(world.api.setDraft).toHaveBeenLastCalledWith('/repo/a.txt', { content: 'two', base: 'one' });
    const bare = makePanel({ onSave });
    await bare._save();
    const none = opened({ noSave: true });
    await none._save();
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('a save that finishes after the panel moved on', () => {
  test('of a file the panel opened again does not take the new text for the saved one', async () => {
    let finish: (value: { ok: boolean }) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          finish = resolve;
        }),
    );
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    const saving = panel._save({ quiet: true });
    panel.open('a.txt', '/repo/a.txt', 'reopened');
    finish({ ok: true });
    await saving;
    expect(panel._savedContent).toBe('reopened');
  });

  test('of another file leaves no draft to remove when none was kept', async () => {
    let finish: (value: { ok: boolean }) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          finish = resolve;
        }),
    );
    const panel = opened({ onSave });
    editorOf(panel).type('one');
    const saving = panel._save({ quiet: true });
    panel.open('b.txt', '/repo/b.txt', 'other');
    finish({ ok: true });
    await saving;
    expect(world.api.removeDraft).not.toHaveBeenCalled();
  });
});

describe('a draft with no base', () => {
  test('starts from what is on disk', () => {
    const panel = opened();
    editorOf(panel).type('typed');
    panel._base = null;
    panel._flushDraft();
    expect(world.api.setDraft).toHaveBeenCalledWith('/repo/a.txt', { content: 'typed', base: 'disk' });
  });
});

describe('the marks of changed lines', () => {
  test("are measured from git's staged copy, else from the text as opened, and only for a file that is saved", async () => {
    world.api.getFileChangeBase.mockResolvedValue({ base: 'staged text' });
    const panel = opened();
    await vi.waitFor(() => {
      expect(world.baseCalls.at(-1)?.[1]).toBe('staged text');
    });
    world.api.getFileChangeBase.mockResolvedValue({ base: null });
    await panel._refreshChangeBase();
    expect(world.baseCalls.at(-1)?.[1]).toBe('disk');
    world.api.getFileChangeBase.mockRejectedValue(new Error('no git'));
    await panel._refreshChangeBase();
    expect(world.baseCalls.at(-1)?.[1]).toBe('disk');
    world.api.getFileChangeBase.mockResolvedValue(undefined);
    await panel._refreshChangeBase();
    Object.assign(world.api, { getFileChangeBase: undefined });
    await panel._refreshChangeBase();
    expect(world.baseCalls.at(-1)?.[1]).toBe('disk');
  });

  test('are not measured for a pad that autosaves, a page without them, a media file or an empty panel', async () => {
    const pad = opened({ autosaveMs: 100 });
    await pad._refreshChangeBase();
    world.without('cmSetChangeBase');
    await opened()._refreshChangeBase();
    await makePanel()._refreshChangeBase();
    expect(world.baseCalls).toEqual([]);
  });

  test('ignore a read that came after another file or a later read', async () => {
    let answer: (value: unknown) => void = () => {};
    world.api.getFileChangeBase.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const panel = makePanel();
    panel.open('a.txt', '/repo/a.txt', 'disk');
    const pending = panel._refreshChangeBase();
    panel.open('b.txt', '/repo/b.txt', 'other');
    answer({ base: 'stale' });
    await pending;
    await vi.waitFor(() => {
      expect(world.baseCalls.some(([, base]) => base === 'stale')).toBe(false);
    });
  });

  test('start again from the last save, without asking git', async () => {
    const panel = opened();
    editorOf(panel).type('saved');
    await panel._save({ quiet: true });
    world.api.getFileChangeBase.mockClear();
    await panel._refreshChangeBase();
    expect(world.api.getFileChangeBase).not.toHaveBeenCalled();
    expect(world.baseCalls.at(-1)?.[1]).toBe('saved');
  });
});
