// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The functions and the window-wide events of the viewer panel (viewer-panel.ts) that do not belong to one panel:
// the text size, the keys of the find bar, the drafts shared between panels, what main tells every panel.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const alerts = vi.hoisted(() => [] as string[]);

vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: string) => {
    alerts.push(message);
  },
}));

import { must, nth } from '../../../../testing/test-dom';
import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelWorld } from './viewer-panel.scenarios';
import { unchecked } from '../../../../testing/stand-in';

type PanelModule = typeof import('./viewer-panel');

let world: PanelWorld;

const setPlatform = (platform: string): void => {
  Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
};

/** The module as a page of that platform loads it (the Mac decides some keys when it loads). */
async function load(platform: string): Promise<PanelModule> {
  vi.resetModules();
  setPlatform(platform);
  return import('./viewer-panel');
}

const key = (init: KeyboardEventInit & { code?: string }): KeyboardEvent => new KeyboardEvent('keydown', init);

beforeEach(() => {
  alerts.length = 0;
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  removePanelWorld();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setPlatform('Linux x86_64');
});

describe('the text size', () => {
  test('is a whole number of steps between the bounds, and none for what is not a number', async () => {
    const { clampViewerFontStep } = await load('Linux x86_64');
    expect([clampViewerFontStep(3.6), clampViewerFontStep('2'), clampViewerFontStep(-99), clampViewerFontStep(99), clampViewerFontStep('x'), clampViewerFontStep(undefined)]).toEqual([4, 2, -4, 12, 0, 0]);
  });

  test('is read from the window storage and remembered, and told to every editor', async () => {
    const { readViewerFontStep, setViewerFontStep, VIEWER_FONT_STEP_EVENT } = await load('Linux x86_64');
    expect(readViewerFontStep()).toBe(0);
    const heard: number[] = [];
    window.addEventListener(VIEWER_FONT_STEP_EVENT, (event) => {
      heard.push(unchecked<CustomEvent<number>>(event).detail);
    });
    setViewerFontStep(40);
    expect(localStorage.getItem('viewerFontStep')).toBe('12');
    expect(readViewerFontStep()).toBe(12);
    expect(heard).toEqual([12]);
  });

  test('is zero when the storage cannot be read, and is still told when it cannot be written', async () => {
    const { readViewerFontStep, setViewerFontStep } = await load('Linux x86_64');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readViewerFontStep()).toBe(0);
    const heard = vi.fn();
    window.addEventListener('viewer-font-step', heard);
    setViewerFontStep(2);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('viewerFindKey', () => {
  test('knows the keys of the find bar off the Mac', async () => {
    const { viewerFindKey, IS_MAC_VIEWER } = await load('Linux x86_64');
    expect(IS_MAC_VIEWER).toBe(false);
    expect([viewerFindKey(key({ key: 'h', ctrlKey: true })), viewerFindKey(key({ key: 'F', ctrlKey: true })), viewerFindKey(key({ key: 'F3' })), viewerFindKey(key({ key: 'F3', shiftKey: true })), viewerFindKey(key({ key: 'g', ctrlKey: true })), viewerFindKey(key({ key: 'O', ctrlKey: true, shiftKey: true }))]).toEqual([
      'replace',
      'find',
      'next',
      'previous',
      'gotoLine',
      'symbol',
    ]);
    expect([
      viewerFindKey(key({ key: 'h', ctrlKey: true, altKey: true })),
      viewerFindKey(key({ key: 'f', ctrlKey: true, shiftKey: true })),
      viewerFindKey(key({ key: 'g', ctrlKey: true, metaKey: true })),
      viewerFindKey(key({ key: 'o', ctrlKey: true, altKey: true, shiftKey: true })),
      viewerFindKey(key({ key: 'x' })),
      viewerFindKey(key({})),
    ]).toEqual([null, null, null, null, null, null]);
  });

  test('knows them on the Mac, where find replace and next are on other keys', async () => {
    const { viewerFindKey, IS_MAC_VIEWER } = await load('MacIntel');
    expect(IS_MAC_VIEWER).toBe(true);
    expect([
      viewerFindKey(key({ key: 'ƒ', metaKey: true, altKey: true, code: 'KeyF' })),
      viewerFindKey(key({ key: 'f', metaKey: true })),
      viewerFindKey(key({ key: 'g', metaKey: true, code: 'KeyG' })),
      viewerFindKey(key({ key: 'g', metaKey: true, shiftKey: true, code: 'KeyG' })),
      viewerFindKey(key({ key: 'F3' })),
      viewerFindKey(key({ key: 'g', ctrlKey: true })),
      viewerFindKey(key({ key: 'o', metaKey: true, shiftKey: true })),
    ]).toEqual(['replace', 'find', 'next', 'previous', 'next', 'gotoLine', 'symbol']);
    expect([viewerFindKey(key({ key: 'h', ctrlKey: true })), viewerFindKey(key({ key: 'f', ctrlKey: true })), viewerFindKey(key({ key: 'g', metaKey: true, altKey: true, code: 'KeyG' }))]).toEqual([null, null, null]);
  });

  test('is not the Mac without a navigator', async () => {
    vi.resetModules();
    vi.stubGlobal('navigator', undefined);
    const { IS_MAC_VIEWER } = await import('./viewer-panel');
    expect(IS_MAC_VIEWER).toBe(false);
  });
});

describe('isTypingTarget', () => {
  test('is true for a field and for editable text, false for anything else', async () => {
    const { isTypingTarget } = await load('Linux x86_64');
    const editable = document.createElement('div');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect([isTypingTarget(document.createElement('input')), isTypingTarget(document.createElement('TEXTAREA')), isTypingTarget(document.createElement('select')), isTypingTarget(editable), isTypingTarget(document.createElement('div')), isTypingTarget(null), isTypingTarget(undefined), isTypingTarget({})]).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('the drafts shared between panels', () => {
  test('compares two texts apart from their line breaks, or as they are without the editor module', async () => {
    const { sameViewerText } = await load('Linux x86_64');
    expect(sameViewerText('a\r\nb', 'a\nb')).toBe(true);
    expect(sameViewerText('a', 'b')).toBe(false);
    world.without('cmNormalizeEol');
    expect(sameViewerText('a\r\nb', 'a\nb')).toBe(false);
    expect(sameViewerText('a', 'a')).toBe(true);
  });

  test('tells the other panels of the file and the window, and flushes every panel into its draft', async () => {
    const mod = await load('Linux x86_64');
    const [one, two] = [makePanel({}, true, mod.ViewerPanel), makePanel({}, true, mod.ViewerPanel)];
    one.open('a.md', '/a.md', 'a');
    two.open('a.md', '/a.md', 'a');
    const heard = vi.fn();
    window.addEventListener('viewer-drafts-changed', heard);
    mod.shareViewerDraft({ filePath: '/a.md', state: 'dirty', content: 'typed' }, one);
    expect(editorOf(two).text).toBe('typed');
    expect(editorOf(one).text).toBe('a');
    expect(heard).toHaveBeenCalledTimes(1);
    mod.shareViewerDraft({ filePath: '/a.md', state: 'dirty', content: 'again' });
    expect(editorOf(one).text).toBe('again');
    editorOf(one).type('mine');
    expect(mod.flushViewerDrafts()).toBe(true);
    expect(world.api.setDraft).toHaveBeenCalledWith('/a.md', { content: 'mine', base: 'a' });
    world.api.setDraft.mockReturnValue({ ok: false, error: 'disk full' });
    editorOf(two).type('theirs');
    expect(mod.flushViewerDrafts()).toBe(false);
  });
});

describe('what main tells the panels', () => {
  test('reloads the panel of a file that changed, and shares a draft another window changed', async () => {
    const mod = await load('Linux x86_64');
    const panel = makePanel({}, true, mod.ViewerPanel);
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'from disk' });
    panel.open('a.md', '/a.md', 'a');
    nth(world.fileChanged, 0)('/other.md');
    expect(world.api.readFileForPanel).not.toHaveBeenCalled();
    nth(world.fileChanged, 0)('/a.md');
    await vi.waitFor(() => {
      expect(editorOf(panel).text).toBe('from disk');
    });
    const heard = vi.fn();
    window.addEventListener('viewer-drafts-changed', heard);
    nth(world.draftChanged, 0)({ filePath: '/a.md', state: 'dirty', content: 'elsewhere', base: 'from disk' });
    expect(editorOf(panel).text).toBe('elsewhere');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('asks git again for the shown panels when the window gets the focus back', async () => {
    const mod = await load('Linux x86_64');
    const shown = makePanel({}, true, mod.ViewerPanel);
    const hidden = makePanel({}, false, mod.ViewerPanel);
    shown.open('a.md', '/a.md', 'a');
    hidden.open('b.md', '/b.md', 'b');
    await vi.waitFor(() => {
      expect(world.api.getFileChangeBase).toHaveBeenCalledTimes(2);
    });
    world.api.getFileChangeBase.mockClear();
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => {
      expect(world.api.getFileChangeBase).toHaveBeenCalledTimes(1);
    });
    expect(world.api.getFileChangeBase).toHaveBeenCalledWith('/a.md');
  });

  test('holds the window while a draft cannot be written, and lets it close otherwise', async () => {
    const mod = await load('Linux x86_64');
    const panel = makePanel({}, true, mod.ViewerPanel);
    panel.open('a.md', '/a.md', 'a');
    const closing = (): Event => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event;
    };
    expect(closing().defaultPrevented).toBe(false);
    editorOf(panel).type('typed');
    world.api.setDraft.mockReturnValue({ ok: false });
    const held = closing();
    expect(held.defaultPrevented).toBe(true);
    expect(unchecked<{ returnValue: unknown }>(held).returnValue).toBe(false);
  });

  test('binds once, and works in a window that cannot hear main', async () => {
    const mod = await load('Linux x86_64');
    Object.assign(world.api, { onFileChanged: undefined, onDraftChanged: undefined });
    makePanel({}, true, mod.ViewerPanel);
    makePanel({}, true, mod.ViewerPanel);
    expect(world.fileChanged).toHaveLength(0);
    expect(world.draftChanged).toHaveLength(0);
  });
});

describe('installViewerPanelEvents', () => {
  const press = (init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  test('opens the find bar of the shown panel on Ctrl+F pressed outside every panel and field', async () => {
    const mod = await load('Linux x86_64');
    mod.installViewerPanelEvents();
    mod.installViewerPanelEvents();
    const first = makePanel({}, true, mod.ViewerPanel);
    const second = makePanel({}, true, mod.ViewerPanel);
    const hidden = makePanel({}, false, mod.ViewerPanel);
    for (const [panel, name] of [
      [first, 'a'],
      [second, 'b'],
      [hidden, 'c'],
    ] as const)
      panel.open(`${name}.txt`, `/${name}.txt`, name);
    const opened: string[] = [];
    Object.assign(window, {
      cmOpenSearch: (view: { text: string }) => {
        opened.push(view.text);
        return true;
      },
    });
    expect(press({ key: 'x', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press({ key: 'f', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(opened).toEqual(['b']);
    first.container.dispatchEvent(new Event('focusin'));
    expect(press({ key: 'f', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(opened).toEqual(['b', 'a']);
    // Inside a panel its own keys take it, and the window's handler leaves it alone.
    expect(press({ key: 'f', ctrlKey: true }, first.container).defaultPrevented).toBe(true);
    expect(opened).toEqual(['b', 'a', 'a']);
    opened.pop();
    expect(press({ key: 'f', ctrlKey: true }, document.body.appendChild(document.createElement('input'))).defaultPrevented).toBe(false);
    expect(opened).toEqual(['b', 'a']);
  });

  test('leaves a key pressed in the editor of a panel to the panel', async () => {
    const mod = await load('Linux x86_64');
    mod.installViewerPanelEvents();
    const panel = makePanel({}, true, mod.ViewerPanel);
    panel.open('a.txt', '/a.txt', 'a');
    const opened = vi.fn(() => true);
    Object.assign(window, { cmOpenSearch: opened });
    expect(press({ key: 'f', ctrlKey: true }, editorOf(panel).dom).defaultPrevented).toBe(false);
    expect(opened).not.toHaveBeenCalled();
  });

  test('does nothing for an event already handled, or with no panel shown', async () => {
    const mod = await load('Linux x86_64');
    mod.installViewerPanelEvents();
    const panel = makePanel({}, false, mod.ViewerPanel);
    panel.open('a.txt', '/a.txt', 'a');
    expect(press({ key: 'f', ctrlKey: true }).defaultPrevented).toBe(false);
    const handled = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
    handled.preventDefault();
    document.body.dispatchEvent(handled);
    expect(handled.defaultPrevented).toBe(true);
  });
});

describe('the keys of the toolbar on a Mac', () => {
  test('Cmd+S saves, and Ctrl+S does not', async () => {
    const mod = await load('MacIntel');
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const panel = makePanel({ onSave }, true, mod.ViewerPanel);
    panel.open('a.txt', '/a.txt', 'a');
    editorOf(panel).type('b');
    const button = must(panel.toolbar.saveBtn);
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(onSave).not.toHaveBeenCalled();
    const event = new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  test('a key with no name is no key', async () => {
    const mod = await load('Linux x86_64');
    const panel = makePanel({}, true, mod.ViewerPanel);
    panel.open('a.txt', '/a.txt', 'a');
    const event = new KeyboardEvent('keydown', { ctrlKey: true, bubbles: true, cancelable: true });
    must(panel.toolbar.saveBtn).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});
