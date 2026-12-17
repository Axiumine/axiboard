// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), a save that does not happen: the notice that says so and why, the text
// that stays unsaved with its draft, an autosave that keeps failing, and a file that changed on disk meanwhile.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelOptions, PanelWorld } from './viewer-panel.scenarios';
import type { ViewerPanel } from './viewer-panel';

let world: PanelWorld;

beforeEach(() => {
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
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
    const onSave = vi.fn(() => new Promise<{ ok: boolean; error: string }>((resolve) => { answer = resolve; }));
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
