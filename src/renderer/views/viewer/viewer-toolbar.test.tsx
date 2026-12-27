// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer toolbar (viewer-toolbar.tsx and its markup, ViewerToolbar.tsx): the buttons each option asks for,
// what the setters change, what the viewer sets on a button, the flashes, the Markdown toggle and the Save key.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/test-dom';
import { emptyViewerToolbarRefs, initialViewerToolbarState } from './ViewerToolbar';
import { createViewerToolbar, flashButtonText, installViewerToolbarKeys, setToolbarButton, toggleMarkdownPreview, viewerActionIconSvg } from './viewer-toolbar';
import type { ViewerToolbarFlags } from './viewer-toolbar';
import { unchecked } from '../../../../testing/stand-in';

const ALL: ViewerToolbarFlags = {
  copyPath: true,
  copyContent: true,
  preview: true,
  wrap: true,
  find: true,
  gotoLine: true,
  save: true,
  openExternal: true,
  share: true,
  reveal: true,
  fontSize: true,
  popOut: true,
  close: true,
  diffToggle: true,
};

const setPlatform = (platform: string): void => {
  Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
};
const setApi = (platform: string | undefined): void => {
  Object.defineProperty(window, 'api', { configurable: true, value: platform === undefined ? undefined : { platform } });
};
const titles = (root: Element): string[] => [...root.querySelectorAll('button')].map((button) => button.title);

beforeEach(() => {
  vi.useFakeTimers();
  setPlatform('Linux x86_64');
  setApi('linux');
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the markup', () => {
  test('has the info block and the controls row, in the order of the options', () => {
    const toolbar = createViewerToolbar(ALL);
    expect(toolbar.el.className).toBe('viewer-toolbar');
    expect([...toolbar.el.children].map((child) => child.className)).toEqual(['viewer-toolbar-info', 'viewer-toolbar-controls']);
    expect(titles(toolbar.el)).toEqual([
      'Copy file path',
      '',
      'Smaller text',
      'Larger text',
      'Toggle markdown preview',
      'Copy raw content',
      'Toggle line wrapping',
      'Find and replace (Ctrl+F)',
      'Go to line (Ctrl+G)',
      'Save changes',
      'Open in default app',
      'Share',
      'Reveal in File Manager',
      'Open in a window of its own',
      'Close panel',
    ]);
    expect(toolbar.diffToggleBtn?.style.display).toBe('none');
    expect(toolbar.dirtyEl.hidden).toBe(true);
    expect(toolbar.closeBtn?.className).toBe('fp-toolbar-btn fp-close-btn fp-icon-btn');
    expect(toolbar.saveBtn?.className).toBe('fp-toolbar-btn fp-save-btn fp-icon-btn');
    expect(toolbar.findBtn?.getAttribute('aria-label')).toBe('Find and replace');
  });

  test('has no button for an option that is off, and no file manager name without Reveal', () => {
    const toolbar = createViewerToolbar();
    expect(toolbar.el.querySelectorAll('button')).toHaveLength(0);
    for (const key of ['previewBtn', 'wrapBtn', 'saveBtn', 'openExternalBtn', 'shareBtn', 'revealBtn', 'closeBtn', 'popOutBtn', 'fontSmallerBtn', 'fontLargerBtn', 'copyPathBtn', 'copyContentBtn', 'diffToggleBtn', 'findBtn', 'gotoLineBtn'] as const) {
      expect(toolbar[key]).toBeNull();
    }
  });

  test('names the file manager of the platform, and the find key of the Mac', () => {
    setPlatform('MacIntel');
    setApi('darwin');
    expect(titles(createViewerToolbar({ reveal: true, find: true }).el)).toEqual(['Find and replace (Cmd+F)', 'Reveal in Finder']);
    setApi('win32');
    expect(titles(createViewerToolbar({ reveal: true }).el)).toEqual(['Reveal in Explorer']);
    setApi(undefined);
    expect(titles(createViewerToolbar({ reveal: true }).el)).toEqual(['Reveal in File Manager']);
  });

  test('exports the icons of the buttons that open something, and a blank state and refs', () => {
    expect(viewerActionIconSvg('fileOutput')).toMatch(/^<svg[^>]*width="14"/);
    expect(initialViewerToolbarState()).toEqual({ title: '', path: '', dirty: false, preview: null, wrap: false, flash: { save: false, copyPath: false, copyContent: false }, buttons: {} });
    expect(Object.values<unknown>({ ...emptyViewerToolbarRefs() }).every((ref) => ref === null)).toBe(true);
  });
});

describe('the setters', () => {
  test('change the title, the path, the dirty dot, the preview toggle and the wrap toggle', () => {
    const toolbar = createViewerToolbar(ALL);
    toolbar.setTitle('notes.md');
    toolbar.setPath('/repo/notes.md');
    toolbar.setDirty(true);
    expect([toolbar.titleEl.textContent, toolbar.pathEl.textContent, toolbar.dirtyEl.hidden]).toEqual(['notes.md', '/repo/notes.md', false]);
    toolbar.setDirty(false);
    expect(toolbar.dirtyEl.hidden).toBe(true);

    const preview = must(toolbar.previewBtn);
    toolbar.setPreviewMode(true);
    expect([preview.classList.contains('active'), preview.title]).toEqual([true, 'Back to editor']);
    setToolbarButton(toolbar, 'previewBtn', { title: 'Preview HTML' });
    expect(preview.title).toBe('Preview HTML');
    toolbar.setPreviewMode(false);
    expect([preview.classList.contains('active'), preview.title]).toEqual([false, 'Toggle markdown preview']);

    const wrap = must(toolbar.wrapBtn);
    toolbar.setWrapMode(true);
    expect(wrap.classList.contains('active')).toBe(true);
    toolbar.setWrapMode(false);
    expect(wrap.classList.contains('active')).toBe(false);
  });

  test('do nothing for a toggle or a flash the toolbar has no button for', () => {
    const toolbar = createViewerToolbar({});
    toolbar.setPreviewMode(true);
    toolbar.setWrapMode(true);
    toolbar.flashSave();
    toolbar.flashCopyPath();
    toolbar.flashCopyContent();
    expect(toolbar.el.querySelectorAll('button')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('flash Save and Copy raw content in green, and Copy path with a check mark, each for its time', () => {
    const toolbar = createViewerToolbar(ALL);
    toolbar.flashSave();
    expect(toolbar.saveBtn?.style.color).toBe('rgb(62, 207, 90)');
    toolbar.flashCopyContent();
    expect(toolbar.copyContentBtn?.style.borderColor).toBe('rgba(62, 207, 90, 0.4)');
    toolbar.flashCopyPath();
    expect(toolbar.copyPathBtn?.textContent).toBe('✓');
    vi.advanceTimersByTime(800);
    expect(toolbar.copyPathBtn?.querySelector('svg')).not.toBeNull();
    vi.advanceTimersByTime(400);
    expect(toolbar.saveBtn?.style.color).toBe('');
    expect(toolbar.copyContentBtn?.style.color).toBe('');
  });
});

describe('setToolbarButton', () => {
  test('hides and shows a button and sets its title, label, pressed state and disabled state', () => {
    const toolbar = createViewerToolbar(ALL);
    const find = must(toolbar.findBtn);
    setToolbarButton(toolbar, 'findBtn', { hidden: true, title: 'Find', label: 'Find now', pressed: true, disabled: true });
    expect([find.style.display, find.title, find.getAttribute('aria-label'), find.getAttribute('aria-pressed'), find.disabled]).toEqual(['none', 'Find', 'Find now', 'true', true]);
    setToolbarButton(toolbar, 'findBtn', { hidden: false, pressed: false, disabled: false });
    expect([find.style.display, find.title, find.getAttribute('aria-pressed'), find.disabled]).toEqual(['', 'Find', 'false', false]);
  });

  test('ignores a button the toolbar does not have, and a toolbar that is not one', () => {
    const toolbar = createViewerToolbar({});
    setToolbarButton(toolbar, 'saveBtn', { hidden: true });
    expect(toolbar.el.querySelectorAll('button')).toHaveLength(0);
    setToolbarButton(unchecked<typeof toolbar>({}), 'saveBtn', { hidden: true });
  });
});

describe('flashButtonText', () => {
  test('flashes an icon button green and gives its colours back', () => {
    const button = document.createElement('button');
    button.className = 'fp-toolbar-btn fp-icon-btn';
    flashButtonText(button, 'Copied');
    expect(button.style.color).toBe('rgb(62, 207, 90)');
    vi.advanceTimersByTime(1200);
    expect([button.style.color, button.style.borderColor]).toEqual(['', '']);
  });

  test('flashes a button that is not coloured by the theme, and follows a theme change meanwhile', () => {
    const button = document.createElement('button');
    button.className = 'fp-icon-btn';
    flashButtonText(button, 'Copied', 100);
    expect(button.style.color).toBe('rgb(62, 207, 90)');
    button.style.color = 'red';
    window.dispatchEvent(new Event('app-theme-changed'));
    expect(button.style.color).toBe('rgb(62, 207, 90)');
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new Event('app-theme-changed'));
    expect(button.style.color).toBe('');
  });

  test('puts a text in place of what a text button holds, then puts it back', () => {
    const button = document.createElement('button');
    button.append(Object.assign(document.createElement('b'), { textContent: 'Copy' }));
    flashButtonText(button, 'Copied', 50);
    expect(button.textContent).toBe('Copied');
    vi.advanceTimersByTime(50);
    expect(button.querySelector('b')?.textContent).toBe('Copy');
  });
});

describe('toggleMarkdownPreview', () => {
  const parts = () => ({
    editorEl: document.createElement('div'),
    previewEl: document.createElement('div'),
    toggleBtn: document.createElement('button'),
  });
  const view = unchecked<never>({ state: { doc: { toString: () => '# Title' } } });

  test('shows the formatted text of the editor, hides the editor and remembers the choice', () => {
    Object.assign(window, { marked: { parse: (text: string) => `<h1>${text.slice(2)}</h1>` } });
    const { editorEl, previewEl, toggleBtn } = parts();
    expect(toggleMarkdownPreview({ editorEl, previewEl, toggleBtn, editorView: view, isPreview: false, storageKey: 'md' })).toBe(true);
    expect(previewEl.innerHTML).toBe('<h1>Title</h1>');
    expect([editorEl.style.display, previewEl.style.display, toggleBtn.title, localStorage.getItem('md')]).toEqual(['none', 'block', 'Back to editor', 'true']);
    expect(toggleBtn.classList.contains('active')).toBe(true);
  });

  test('reads the text the editor module gives, and an empty text without an editor', () => {
    Object.assign(window, { marked: { parse: (text: string) => `[${text}]` }, cmGetText: () => 'from module' });
    const first = parts();
    toggleMarkdownPreview({ ...first, editorView: view });
    expect(first.previewEl.innerHTML).toBe('[from module]');
    expect(localStorage).toHaveLength(0);
    const second = parts();
    toggleMarkdownPreview({ ...second });
    expect(second.previewEl.innerHTML).toBe('[]');
    delete unchecked<{ cmGetText?: unknown }>(window).cmGetText;
    delete unchecked<{ marked?: unknown }>(window).marked;
  });

  test('goes back to the editor', () => {
    const { editorEl, previewEl, toggleBtn } = parts();
    toggleBtn.classList.add('active');
    expect(toggleMarkdownPreview({ editorEl, previewEl, toggleBtn, isPreview: true, storageKey: 'md' })).toBe(false);
    expect([editorEl.style.display, previewEl.style.display, toggleBtn.title, localStorage.getItem('md')]).toEqual(['', 'none', 'Toggle markdown preview', 'false']);
    expect(toggleBtn.classList.contains('active')).toBe(false);
    expect(toggleMarkdownPreview({ ...parts(), isPreview: true })).toBe(false);
  });
});

describe('installViewerToolbarKeys', () => {
  const press = (init: KeyboardEventInit): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true, ...init });
    document.dispatchEvent(event);
    return event;
  };

  test('keeps the browser from saving the page with Ctrl+S, and Cmd+S on a Mac, and nothing else', () => {
    installViewerToolbarKeys();
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(true);
    expect(press({ metaKey: true }).defaultPrevented).toBe(false);
    expect(press({ ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(press({ ctrlKey: true, altKey: true }).defaultPrevented).toBe(false);
    expect(press({ ctrlKey: true, key: 'x' }).defaultPrevented).toBe(false);
    setPlatform('MacIntel');
    expect(press({ metaKey: true }).defaultPrevented).toBe(true);
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(false);
  });
});
