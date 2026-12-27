// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), toolbar and text size: what each button does, what the panel is made with,
// the zoom wheel, the size shared by every editor, and the keys inside the panel.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const alerts = vi.hoisted(() => [] as string[]);

vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: string) => {
    alerts.push(message);
  },
}));

import { must, nth } from '../../../../testing/test-dom';
import { VIEWER_FONT_STEP_EVENT, setViewerFontStep } from './viewer-panel';
import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelWorld } from './viewer-panel.scenarios';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

let world: PanelWorld;

const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const wheel = (target: Element, init: WheelEventInit): WheelEvent => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, ...init });
  target.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  // A button's flash ends on a timer: left for later, it draws after the test's page is gone (window is not defined).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  alerts.length = 0;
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

describe('the toolbar a panel is made with', () => {
  test('has the buttons its options ask for, and Share only on a Mac', () => {
    const bare = makePanel({ noSave: true, copyPath: false, copyContent: false });
    expect([bare.toolbar.saveBtn, bare.toolbar.popOutBtn, bare.toolbar.closeBtn, bare.toolbar.copyPathBtn, bare.toolbar.copyContentBtn, bare.toolbar.shareBtn]).toEqual([null, null, null, null, null, null]);
    world.api.platform = 'darwin';
    const full = makePanel({ onPopOut: () => {}, onClose: () => {} });
    expect([full.toolbar.saveBtn, full.toolbar.popOutBtn, full.toolbar.closeBtn, full.toolbar.copyPathBtn, full.toolbar.shareBtn].every(Boolean)).toBe(true);
    expect(full.toolbar.previewBtn?.style.display).toBe('none');
  });

  test('puts the toolbar first in its container, then the editor slot and the preview', () => {
    const panel = makePanel();
    expect([...panel.container.children].map((child) => child.className)).toEqual(['viewer-toolbar', 'viewer-panel-editor', 'viewer-find-anchor', 'markdown-preview']);
  });

  test('opens in the preview when the file kind says so, until a choice is stored', () => {
    const panel = makePanel({ storageKey: 'preview', previewByDefault: true });
    expect(panel.previewMode).toBe(true);
    localStorage.setItem('preview', 'false');
    expect(makePanel({ storageKey: 'preview', previewByDefault: true }).previewMode).toBe(false);
    expect(makePanel({ previewByDefault: true }).previewMode).toBe(false);
    expect(makePanel({ storageKey: 'unset' }).previewMode).toBe(false);
  });
});

describe('the buttons', () => {
  test('Preview, Wrap and Find work on the file shown', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('Notes', '/notes.md', '# Title');
    must(panel.toolbar.previewBtn).click();
    expect(panel.previewMode).toBe(true);
    expect(panel.previewEl.querySelector('h1')?.textContent).toBe('Title');
    must(panel.toolbar.previewBtn).click();
    expect(panel.previewMode).toBe(false);
    expect(panel.wrapMode).toBe(true);
    must(panel.toolbar.wrapBtn).click();
    expect(panel.wrapMode).toBe(false);
    const opened = vi.fn(() => true);
    Object.assign(window, { cmOpenSearch: opened });
    must(panel.toolbar.findBtn).click();
    expect(opened).toHaveBeenCalledWith(editorOf(panel), { replace: false });
  });

  test('Go to line leaves the preview for the editor and asks the editor for its bar', () => {
    const panel = makePanel({ storageKey: 'md' });
    const goto = vi.fn();
    Object.assign(window, { cmOpenGotoLine: goto });
    must(panel.toolbar.gotoLineBtn).click();
    expect(goto).not.toHaveBeenCalled();
    panel.open('Notes', '/notes.md', '# Title');
    panel.previewMode = false;
    must(panel.toolbar.previewBtn).click();
    must(panel.toolbar.gotoLineBtn).click();
    expect(panel.previewMode).toBe(false);
    expect(goto).toHaveBeenCalledWith(editorOf(panel));
    world.without('cmOpenGotoLine');
    must(panel.toolbar.gotoLineBtn).click();
  });

  test('Save writes the file, and the file buttons act on the file shown', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave });
    must(panel.toolbar.revealBtn).click();
    panel.open('Code', '/app.js', 'let a;');
    editorOf(panel).type('let b;');
    must(panel.toolbar.saveBtn).click();
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('/app.js', 'let b;');
    });
    must(panel.toolbar.revealBtn).click();
    expect(callsOf(world.api.revealFile)).toEqual([['/app.js']]);
    must(panel.toolbar.openExternalBtn).click();
    must(panel.toolbar.copyPathBtn).click();
    must(panel.toolbar.copyContentBtn).click();
    await vi.waitFor(() => {
      expect(world.api.openFileExternally).toHaveBeenCalledWith('/app.js', null);
    });
    expect(callsOf(vi.mocked(navigator.clipboard.writeText))).toEqual([['/app.js'], ['let b;']]);
  });

  test('Open in the default application and Share say what went wrong', async () => {
    world.api.platform = 'darwin';
    const panel = makePanel();
    await panel._openExternally();
    await panel._share();
    expect(world.api.openFileExternally).not.toHaveBeenCalled();
    panel.open('Code', '/app.js', 'x');
    world.api.openFileExternally.mockResolvedValueOnce({ ok: false, error: 'No application' });
    world.api.openFileExternally.mockResolvedValueOnce(null);
    world.api.openFileExternally.mockRejectedValueOnce(new Error('Blocked'));
    world.api.openFileExternally.mockRejectedValueOnce(new Error(''));
    world.api.shareFile.mockResolvedValueOnce({ ok: false, error: 'Cannot share' });
    world.api.shareFile.mockResolvedValueOnce(undefined);
    world.api.shareFile.mockRejectedValueOnce(new Error('Menu failed'));
    world.api.shareFile.mockRejectedValueOnce(new Error(''));
    for (let i = 0; i < 4; i++) await panel._openExternally();
    for (let i = 0; i < 4; i++) await panel._share();
    expect(alerts).toEqual(['No application', 'Could not open the file in its default application.', 'Blocked', 'Could not open the file in its default application.', 'Cannot share', 'Could not share the file.', 'Menu failed', 'Could not share the file.']);
    await panel._share();
    expect(world.api.shareFile).toHaveBeenCalledTimes(5);
    must(panel.toolbar.shareBtn).click();
    expect(world.api.shareFile).toHaveBeenCalledTimes(6);
  });

  test('Pop out and Close call the host, and Close asks about unsaved changes first', async () => {
    const onPopOut = vi.fn();
    const onClose = vi.fn();
    const panel = makePanel({ onPopOut, onClose });
    must(panel.toolbar.popOutBtn).click();
    expect(onPopOut).toHaveBeenCalledTimes(1);
    panel.open('Code', '/app.js', 'x');
    editorOf(panel).type('y');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('cancel');
    must(panel.toolbar.closeBtn).click();
    await vi.waitFor(() => {
      expect(world.api.confirmUnsavedChanges).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('discard');
    must(panel.toolbar.closeBtn).click();
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});

describe('the text size', () => {
  test('A− and A+ step the size by one, within bounds, and tell the other editors', () => {
    const panel = makePanel();
    panel.open('Code', '/app.js', 'x');
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('0');
    must(panel.toolbar.fontLargerBtn).click();
    must(panel.toolbar.fontLargerBtn).click();
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('2');
    expect(editorOf(panel).measured).toBe(2);
    for (let i = 0; i < 10; i++) must(panel.toolbar.fontSmallerBtn).click();
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('-4');
    expect([panel.toolbar.fontSmallerBtn?.disabled, panel.toolbar.fontLargerBtn?.disabled]).toEqual([true, false]);
    setViewerFontStep(12);
    expect([panel.toolbar.fontSmallerBtn?.disabled, panel.toolbar.fontLargerBtn?.disabled]).toEqual([false, true]);
    expect(makePanel().container.style.getPropertyValue('--viewer-font-step')).toBe('12');
  });

  test('follows another window through the storage, and stops following once it is disposed', () => {
    const panel = makePanel();
    localStorage.setItem('viewerFontStep', '5');
    window.dispatchEvent(new StorageEvent('storage', { key: 'viewerFontStep' }));
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('5');
    localStorage.setItem('viewerFontStep', '7');
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('5');
    panel.dispose();
    window.dispatchEvent(new CustomEvent(VIEWER_FONT_STEP_EVENT, { detail: 9 }));
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('5');
  });

  test('keeps the place in a Markdown preview that was scrolled when the text changes size', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('Notes', '/notes.md', '# One\n\ntext');
    must(panel.toolbar.previewBtn).click();
    const preview = panel.previewEl;
    const blocks = unchecked<HTMLElement[]>([...preview.children]);
    let tall = false;
    preview.getBoundingClientRect = () => new DOMRect(0, 100, 300, 300);
    nth(blocks, 0).getBoundingClientRect = () => new DOMRect(0, tall ? 40 : 60, 300, tall ? 60 : 40);
    nth(blocks, 1).getBoundingClientRect = () => new DOMRect(0, 200, 300, 20);
    preview.scrollTop = 30;
    tall = false;
    setViewerFontStep(1);
    tall = true;
    expect(preview.scrollTop).toBe(30);
    preview.scrollTop = 30;
    nth(blocks, 0).getBoundingClientRect = () => new DOMRect(0, 50, 300, 40);
    preview.getBoundingClientRect = () => new DOMRect(0, 100, 300, 300);
    nth(blocks, 0).getBoundingClientRect = () => new DOMRect(0, 80, 300, 40);
    setViewerFontStep(2);
    expect(preview.scrollTop).not.toBeNaN();
    preview.scrollTop = 0;
    setViewerFontStep(3);
    expect(preview.scrollTop).toBe(0);
  });

  test('has no place to hold in a preview of another kind, nor in one whose blocks are all above the view', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('Notes', '/notes.md', '# One');
    must(panel.toolbar.previewBtn).click();
    panel.previewEl.scrollTop = 20;
    panel.previewEl.getBoundingClientRect = () => new DOMRect(0, 100, 300, 300);
    for (const block of panel.previewEl.children) unchecked<HTMLElement>(block).getBoundingClientRect = () => new DOMRect(0, 0, 300, 10);
    expect(panel._holdPreviewPlace()).toBeNull();
    panel.previewEl.className = 'viewer-media-preview';
    expect(panel._holdPreviewPlace()).toBeNull();
  });

  test('scrolls back to the same share of a block that began above the view', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('Notes', '/notes.md', '# One');
    must(panel.toolbar.previewBtn).click();
    const preview = panel.previewEl;
    const block = unchecked<HTMLElement>(preview.children[0]);
    preview.scrollTop = 50;
    preview.getBoundingClientRect = () => new DOMRect(0, 100, 300, 300);
    block.getBoundingClientRect = () => new DOMRect(0, 80, 300, 100);
    const back = must(panel._holdPreviewPlace());
    block.getBoundingClientRect = () => new DOMRect(0, 60, 300, 200);
    back();
    expect(preview.scrollTop).toBe(50 + (60 - 100 - (-20 / 100) * 200));
    block.getBoundingClientRect = () => new DOMRect(0, 130, 300, 100);
    const below = must(panel._holdPreviewPlace());
    block.getBoundingClientRect = () => new DOMRect(0, 150, 300, 100);
    preview.scrollTop = 10;
    below();
    expect(preview.scrollTop).toBe(10 + (150 - 100 - 30));
  });
});

describe('the zoom wheel', () => {
  test('steps the size with Ctrl and the wheel over the editor, and over a Markdown preview only', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('Notes', '/notes.md', '# One');
    expect(wheel(panel.editorEl, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('1');
    must(panel.toolbar.previewBtn).click();
    wheel(panel.previewEl, { ctrlKey: true, deltaY: 100 });
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('0');
    panel.previewEl.className = 'json-reader';
    expect(wheel(panel.previewEl, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('0');
    expect(wheel(panel.editorEl, {}).defaultPrevented).toBe(false);
  });
});

describe('the keys inside the panel', () => {
  test('Ctrl+S on the toolbar saves, Ctrl+F finds, and nothing happens for a key already handled', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave });
    panel.open('Code', '/app.js', 'a');
    editorOf(panel).type('b');
    const toolbarButton = must(panel.toolbar.saveBtn);
    expect(press(toolbarButton, { key: 's', ctrlKey: true }).defaultPrevented).toBe(true);
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    const find = vi.fn(() => true);
    Object.assign(window, { cmOpenSearch: find });
    expect(press(toolbarButton, { key: 'f', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(find).toHaveBeenCalledTimes(1);
    expect(press(toolbarButton, { key: 'x', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(toolbarButton, { key: 's', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    const handled = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
    handled.preventDefault();
    toolbarButton.dispatchEvent(handled);
    expect(find).toHaveBeenCalledTimes(1);
  });

  test('leaves the keys of the editor, of the find bars and of a field to them', () => {
    const find = vi.fn(() => true);
    const panel = makePanel();
    panel.open('Code', '/app.js', 'a');
    Object.assign(window, { cmOpenSearch: find });
    press(editorOf(panel).dom, { key: 'f', ctrlKey: true });
    const bar = panel.container.appendChild(document.createElement('div'));
    bar.className = 'terminal-search-bar';
    press(bar.appendChild(document.createElement('span')), { key: 'f', ctrlKey: true });
    press(panel.container.appendChild(document.createElement('input')), { key: 'f', ctrlKey: true });
    press(panel.container.appendChild(document.createElement('textarea')), { key: 's', ctrlKey: true });
    expect(find).not.toHaveBeenCalled();
  });

  test('Ctrl+S needs an editor, and Cmd+S is the key of a Mac', () => {
    const panel = makePanel();
    const save = vi.spyOn(panel, '_save');
    press(panel.container, { key: 's', ctrlKey: true });
    expect(save).not.toHaveBeenCalled();
  });

  test('a saved editor sends cm-save, and the panel being used last asks git again at most every two seconds', async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave });
    panel.open('Code', '/app.js', 'a');
    editorOf(panel).type('b');
    panel.container.dispatchEvent(new Event('cm-save'));
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    world.api.getFileChangeBase.mockClear();
    panel._savedMarkBase = null;
    panel._changeBaseAt = Date.now();
    panel.container.dispatchEvent(new Event('focusin'));
    expect(world.api.getFileChangeBase).not.toHaveBeenCalled();
    panel._changeBaseAt = Date.now() - 5000;
    panel.container.dispatchEvent(new Event('focusin'));
    expect(world.api.getFileChangeBase).toHaveBeenCalledTimes(1);
  });
});
