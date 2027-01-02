// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), a save that does not happen: the notice that says so and why, the text
// that stays unsaved with its draft, an autosave that keeps failing, and a file that changed on disk meanwhile.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { must } from '../../../../testing/test-dom';
import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelOptions, PanelWorld } from './viewer-panel.scenarios';
import type { ViewerPanel } from './viewer-panel';
import { callsOf } from '../../../../testing/must';

let world: PanelWorld;

beforeEach(() => {
  // A save that works flashes the toolbar's button on a timer, which renders: it must not outlive the test.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  vi.clearAllTimers();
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

test('in a file of more than one kind of line end a pick is unsaved, also of the kind the text reads with, until a save writes it', async () => {
  const onSave = vi.fn().mockResolvedValue({ ok: true, version: 'v2' });
  const panel = opened({ onSave }, 'a.txt', 'a\r\nb\n');
  expect(panel.isDirty()).toBe(false);
  Reflect.set(window, 'cmEolChosen', () => true);
  expect(panel.isDirty()).toBe(true);
  await panel._save();
  expect(onSave).toHaveBeenCalledTimes(1);
  // The file has one kind now: the pick that stays in the editor changes nothing more.
  expect(panel.isDirty()).toBe(false);
  Reflect.deleteProperty(window, 'cmEolChosen');
});

describe('a save that did not happen', () => {
  test('says that it was not saved and why, and the text stays unsaved with its draft', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: false, error: 'EACCES: permission denied' });
    const panel = opened({ onSave });
    editorOf(panel).type('mine');
    panel._flushDraft();
    await panel._save();
    expect(panel.noticeEl.hidden).toBe(false);
    expect(panel.noticeEl.textContent).toBe('Axiboard could not save this file (EACCES: permission denied). Your changes are kept: save again.');
    expect([panel.isDirty(), panel._savedContent, panel._draftStored]).toEqual([true, 'disk', true]);
    expect(world.api.removeDraft).not.toHaveBeenCalled();
  });

  test('says so without a reason when the host gave none', async () => {
    const panel = opened({ onSave: vi.fn().mockResolvedValue({ ok: false }) });
    editorOf(panel).type('mine');
    await panel._save();
    expect(panel.noticeEl.textContent).toBe('Axiboard could not save this file. Your changes are kept: save again.');
  });

  test('says so when the host throws, whatever it throws', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockRejectedValueOnce('gone');
    const panel = opened({ onSave });
    editorOf(panel).type('mine');
    await panel._save();
    expect(panel.noticeEl.textContent).toContain('(disk full)');
    await panel._save();
    expect(panel.noticeEl.textContent).toContain('(gone)');
    expect(panel.isDirty()).toBe(true);
  });

  test('says nothing when the host answers nothing, and goes when a later save works', async () => {
    const onSave = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ok: false, error: 'x' }).mockResolvedValue({ ok: true });
    const panel = opened({ onSave });
    editorOf(panel).type('mine');
    await panel._save();
    expect(panel._ui.bars).toEqual([]);
    await panel._save();
    expect(panel.noticeEl.hidden).toBe(false);
    await panel._save();
    expect([panel.noticeEl.hidden, panel._saveFailed, panel.isDirty()]).toEqual([true, false, false]);
  });

  test('stays up while the draft is written again, and goes with the next file shown', async () => {
    const panel = opened({ onSave: vi.fn().mockResolvedValue({ ok: false, error: 'x' }) });
    editorOf(panel).type('mine');
    await panel._save();
    editorOf(panel).type('mine more');
    panel._flushDraft();
    expect(panel.noticeEl.hidden).toBe(false);
    panel.discardDraft();
    panel.open('b.txt', '/repo/b.txt', 'other');
    expect([panel.noticeEl.hidden, panel._saveFailed]).toEqual([true, false]);
  });

  test('is said once by an autosave that keeps failing', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue({ ok: false, error: 'read-only' });
    const panel = opened({ onSave, autosaveMs: 100 });
    editorOf(panel).type('one');
    await vi.advanceTimersByTimeAsync(100);
    expect(onSave).toHaveBeenCalledTimes(1);
    const painted = vi.spyOn(panel, '_paint');
    editorOf(panel).type('two');
    await vi.advanceTimersByTimeAsync(500);
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(painted).not.toHaveBeenCalled();
    expect(panel.noticeEl.hidden).toBe(false);
    expect(world.api.setDraft).toHaveBeenLastCalledWith('/repo/a.txt', { content: 'two', base: 'disk' });
  });

  test('says nothing about a file the panel no longer shows', async () => {
    let answer: (value: { ok: boolean; error: string }) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<{ ok: boolean; error: string }>((resolve) => {
          answer = resolve;
        }),
    );
    const panel = opened({ onSave });
    editorOf(panel).type('mine');
    const saving = panel._save();
    panel.open('b.txt', '/repo/b.txt', 'other');
    answer({ ok: false, error: 'x' });
    await saving;
    expect(panel._ui.bars).toEqual([]);
    const again = opened({ onSave });
    editorOf(again).type('mine');
    const second = again._save();
    again.open('a.txt', '/repo/a.txt', 'disk again');
    answer({ ok: false, error: 'x' });
    await second;
    expect(again._ui.bars).toEqual([]);
  });
});

/** A panel whose file was read with a version; `onSave` is what the host does. */
function readWith(onSave: NonNullable<PanelOptions['onSave']>, version = 'v1', text = 'disk'): ViewerPanel {
  const panel = makePanel({ onSave });
  panel.open('a.txt', '/repo/a.txt', text, { version });
  return panel;
}

const click = (panel: ViewerPanel, action: string): void => {
  must(panel.conflictEl.querySelector<HTMLElement>(`[data-act="${action}"]`)).click();
};

const changed = { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v2' };

describe('the version of the file', () => {
  test('is sent back with each save, and is the one the last save wrote', async () => {
    const onSave = vi.fn().mockResolvedValueOnce({ ok: true, version: 'v2' }).mockResolvedValue({ ok: true });
    const panel = readWith(onSave);
    editorOf(panel).type('one');
    await panel._save();
    editorOf(panel).type('two');
    await panel._save();
    editorOf(panel).type('three');
    await panel._save();
    expect(callsOf(onSave)).toEqual([
      ['/repo/a.txt', 'one', { expectedVersion: 'v1' }],
      ['/repo/a.txt', 'two', { expectedVersion: 'v2' }],
      ['/repo/a.txt', 'three'],
    ]);
  });

  test('is not sent for a file that is gone: it is made again', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave });
    panel.open('a.txt', '/repo/a.txt', 'was', { version: 'v1', missing: true });
    await panel._save();
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'was', { create: true });
  });

  test('comes with a file opened by Go to Definition, and with a change seen on disk', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave });
    panel.open('a.txt', '/repo/a.txt', 'disk');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'other', version: 'v7' });
    await panel.openHere('/repo/b.txt');
    editorOf(panel).type('mine');
    await panel._save();
    expect(onSave).toHaveBeenLastCalledWith('/repo/b.txt', 'mine', { expectedVersion: 'v7' });
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'mine', version: 'v8' });
    await panel._reloadFromDisk();
    editorOf(panel).type('more');
    await panel._save();
    expect(onSave).toHaveBeenLastCalledWith('/repo/b.txt', 'more', { expectedVersion: 'v8' });
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'theirs', version: 'v9' });
    panel._saving = false;
    await panel._reloadFromDisk();
    expect(panel._diskVersion).toBe('v9');
  });

  test('is not held to when another viewer of the file saved it', () => {
    const panel = readWith(vi.fn());
    panel._draftChangedElsewhere({ filePath: '/repo/a.txt', state: 'clean', content: 'saved elsewhere' });
    expect(panel._diskVersion).toBeUndefined();
  });

  test('stays the one on disk when a draft is put back and the file had moved on: Keep Mine goes on from it', async () => {
    world.api.getDraft.mockReturnValue({ content: 'edited', base: 'older disk' });
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = readWith(onSave);
    click(panel, 'keep');
    await panel._save();
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'edited', { expectedVersion: 'v1' });
  });
});

describe('a save over a file that changed on disk', () => {
  test('is not made: the panel asks, and Keep Mine then a save writes', async () => {
    // Main writes only over the file it holds: the version on disk is v2, whatever the panel read.
    const onSave = vi.fn((_path: string, _content: string, options?: { expectedVersion?: string }) => Promise.resolve(options?.expectedVersion === 'v2' ? { ok: true, version: 'v3' } : changed));
    const panel = readWith(onSave);
    editorOf(panel).type('mine');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'theirs', version: 'v2' });
    await panel._save();
    expect(panel.conflictEl.hidden).toBe(false);
    expect([panel._diskContent, panel.isDirty(), panel._ui.bars]).toEqual(['theirs', true, ['conflict']]);
    expect(editorOf(panel).text).toBe('mine');
    await panel._save();
    expect(onSave).toHaveBeenLastCalledWith('/repo/a.txt', 'mine', { expectedVersion: 'v1' });
    expect([panel.isDirty(), panel.conflictEl.hidden]).toEqual([true, false]);
    click(panel, 'keep');
    await panel._save();
    expect(onSave).toHaveBeenLastCalledWith('/repo/a.txt', 'mine', { expectedVersion: 'v2' });
    expect([panel.isDirty(), panel.conflictEl.hidden, panel._diskVersion]).toEqual([false, true, 'v3']);
  });

  test('is not made, and Reload takes the file as it is', async () => {
    const onSave = vi.fn().mockResolvedValue(changed);
    const panel = readWith(onSave);
    editorOf(panel).type('mine');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'theirs', version: 'v2' });
    await panel._save({ quiet: true });
    click(panel, 'reload');
    expect([editorOf(panel).text, panel.isDirty(), panel._diskVersion]).toEqual(['theirs', false, 'v2']);
  });

  test('settles itself when the file now holds the text, or when there was nothing unsaved', async () => {
    const onSave = vi.fn().mockResolvedValue(changed);
    const panel = readWith(onSave);
    editorOf(panel).type('same');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'same', version: 'v2' });
    await panel._save();
    expect([panel.isDirty(), panel._ui.bars, panel._diskVersion]).toEqual([false, [], 'v2']);
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'theirs', version: 'v3' });
    await panel._save();
    expect([editorOf(panel).text, panel._diskVersion, panel._ui.bars]).toEqual(['theirs', 'v3', []]);
  });

  test('says it was not saved when the file cannot be read again', async () => {
    const panel = readWith(vi.fn().mockResolvedValue(changed));
    editorOf(panel).type('mine');
    world.api.readFileForPanel.mockResolvedValue({ ok: false, error: 'gone' });
    await panel._save();
    expect(panel.noticeEl.textContent).toBe('Axiboard could not save this file (The file changed on the computer). Your changes are kept: save again.');
    expect(panel.isDirty()).toBe(true);
  });

  test('asks nothing of a panel that shows other text by now', async () => {
    let answer: (value: typeof changed) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<typeof changed>((resolve) => {
          answer = resolve;
        }),
    );
    const panel = readWith(onSave);
    editorOf(panel).type('mine');
    const saving = panel._save();
    panel.open('b.txt', '/repo/b.txt', 'other');
    answer(changed);
    await saving;
    expect(world.api.readFileForPanel).not.toHaveBeenCalled();
    expect(panel._ui.bars).toEqual([]);
  });

  test('is never made by an autosave: the file on disk stays what it is until the question is answered', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue(changed);
    const panel = makePanel({ onSave, autosaveMs: 100 });
    panel.open('a.txt', '/repo/a.txt', 'disk', { version: 'v1' });
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'theirs', version: 'v2' });
    editorOf(panel).type('mine');
    await vi.advanceTimersByTimeAsync(100);
    expect(onSave).toHaveBeenCalledWith('/repo/a.txt', 'mine', { expectedVersion: 'v1' });
    expect(panel.conflictEl.hidden).toBe(false);
    expect(panel.isDirty()).toBe(true);
  });
});
