// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), going to places: a line, a range, Go Back and Go Forward, another file, the
// links of a Markdown preview and the sections they name, and the find bars of the editor and of the preview.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const alerts = vi.hoisted(() => [] as string[]);

vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: string) => {
    alerts.push(message);
  },
}));

import { exactly, must, nth } from '../../../../testing/test-dom';
import type { ViewerPanel } from './viewer-panel';
import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelWorld } from './viewer-panel.scenarios';
import { unchecked } from '../../../../testing/stand-in';

let world: PanelWorld;

const TEXT = 'one\ntwo\nthree';

beforeEach(() => {
  alerts.length = 0;
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  removePanelWorld();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A panel with a file open (a text file, unless the name says Markdown). */
function opened(name = 'a.txt', text = TEXT, options = {}): ViewerPanel {
  const panel = makePanel(options);
  panel.open(name, `/repo/${name}`, text);
  return panel;
}

describe('goToLocation and selectRange', () => {
  test('puts the cursor at a line and column, kept inside the file', () => {
    const panel = opened();
    panel.goToLocation(2, 3);
    expect(editorOf(panel).head).toBe(6);
    panel.goToLocation(99, 99);
    expect(editorOf(panel).head).toBe(13);
    panel.goToLocation(1);
    expect(editorOf(panel).head).toBe(0);
    panel.goToLocation(2, Number.NaN);
    expect(editorOf(panel).head).toBe(4);
    expect(editorOf(panel).dispatched.at(-1)?.scrollIntoView).toBe(true);
    const moves = editorOf(panel).dispatched.length;
    for (const line of [0, -1, 1.5, Number.NaN]) panel.goToLocation(line);
    expect(editorOf(panel).dispatched).toHaveLength(moves);
    const empty = makePanel();
    empty.goToLocation(1);
    expect(empty.editorView).toBeNull();
  });

  test('leaves the preview for the editor first', () => {
    const panel = opened('a.md', '# a\n\nb', { storageKey: 'md' });
    panel._togglePreview();
    panel.goToLocation(3);
    expect(panel.previewMode).toBe(false);
    panel._togglePreview();
    panel.selectRange(1, 0, 1);
    expect(panel.previewMode).toBe(false);
  });

  test('selects a range, centred, and cuts it at the end of its line', () => {
    const panel = opened();
    panel.selectRange(2, 1, 5);
    expect([editorOf(panel).anchor, editorOf(panel).head]).toEqual([5, 7]);
    const spec = must(editorOf(panel).dispatched.at(-1));
    expect(spec.effects).toEqual([{ scrollTo: 5, options: { y: 'center' } }]);
    expect(spec.scrollIntoView).toBe(false);
    panel.selectRange(99, 99, 99);
    expect([editorOf(panel).anchor, editorOf(panel).head]).toEqual([13, 13]);
    panel.selectRange(1, Number.NaN, Number.NaN);
    expect([editorOf(panel).anchor, editorOf(panel).head]).toEqual([0, 0]);
    world.without('CMEditorView');
    panel.selectRange(1, 0, 2);
    expect(editorOf(panel).dispatched.at(-1)).toMatchObject({ effects: [], scrollIntoView: true });
    const moves = editorOf(panel).dispatched.length;
    panel.selectRange(0, 0, 1);
    panel.selectRange(1.5, 0, 1);
    expect(editorOf(panel).dispatched).toHaveLength(moves);
    const empty = makePanel();
    empty.selectRange(1, 0, 1);
    expect(empty.editorView).toBeNull();
  });
});

/** What the panel gives its editor to open a place and to step back and forth. */
interface EditorHooks {
  openLocation(filePath: string, at?: { line?: number; column?: number }): Promise<unknown>;
  remember(): void;
  back(): boolean;
  forward(): boolean;
}

describe('Go Back and Go Forward', () => {
  const hooks = (panel: ViewerPanel): EditorHooks => unchecked<EditorHooks>(editorOf(panel).options.hooks);

  test('remember where the cursor was, once for a line, and forget the forward places', () => {
    const history = { back: [], forward: [{ filePath: '/x', line: 1 }] };
    const panel = opened('a.txt', TEXT, { history });
    panel.goToLocation(2, 1);
    hooks(panel).remember();
    hooks(panel).remember();
    expect(history.back).toEqual([{ filePath: '/repo/a.txt', line: 2, column: 1 }]);
    expect(history.forward).toEqual([]);
    for (let line = 1; line <= 49; line++) {
      history.back.push(unchecked<never>({ filePath: '/f', line }));
    }
    hooks(panel).remember();
    expect(history.back).toHaveLength(50);
    const empty = makePanel();
    expect(empty._here()).toBeNull();
    empty._remember();
    expect(empty._history.back).toEqual([]);
  });

  test('open a place through the panel, with none given as the top of the file', async () => {
    const panel = opened();
    await hooks(panel).openLocation('/repo/a.txt');
    expect(editorOf(panel).head).toBe(0);
    expect(editorOf(panel).focused).toBe(1);
  });

  test('step to the place last remembered, and put here on the other list', () => {
    const history = { back: [{ filePath: '/repo/a.txt', line: 3, column: 2 }], forward: [] };
    const panel = opened('a.txt', TEXT, { history });
    panel.goToLocation(1, 1);
    expect(hooks(panel).back()).toBe(true);
    expect(editorOf(panel).head).toBe(9);
    expect(history.forward).toEqual([{ filePath: '/repo/a.txt', line: 1, column: 1 }]);
    expect(hooks(panel).back()).toBe(false);
    expect(hooks(panel).forward()).toBe(true);
    expect(history.back).toHaveLength(1);
    const lone = makePanel({ history: { back: [{ filePath: '/repo/a.txt', line: 1 }], forward: [], edits: [] } });
    expect(lone._step(lone._history.back, lone._history.forward)).toBe(true);
    expect(lone._history.forward).toEqual([]);
  });
});

describe('opening another file', () => {
  test('goes to the line in this file, or asks the host, else opens it here', async () => {
    const panel = opened();
    const view = editorOf(panel);
    expect(await panel._openLocation('/repo/a.txt', { line: 2 })).toBe(view);
    expect([view.head, view.focused]).toEqual([4, 1]);
    await panel._openLocation('/repo/a.txt');
    expect(view.head).toBe(0);
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'other text' });
    await panel._openLocation('/repo/b.txt', { line: 1, column: 2 });
    expect(panel.filePath).toBe('/repo/b.txt');
    expect(panel.getContent()).toBe('other text');
  });

  test('lets the host open it, in this panel, in a panel of its own, or not at all', async () => {
    const other = opened('c.txt', 'c');
    const openFile = vi.fn();
    const panel = makePanel({ openFile });
    panel.open('a.txt', '/repo/a.txt', 'a');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: 'here' });
    openFile.mockResolvedValueOnce(undefined);
    expect(await panel._openLocation('/repo/b.txt')).toBeNull();
    openFile.mockImplementationOnce(() => {
      panel.open('b.txt', '/repo/b.txt', 'b');
    });
    expect(await panel._openLocation('/repo/b.txt')).toBe(editorOf(panel));
    openFile.mockResolvedValueOnce(other);
    expect(await panel._openLocation('/repo/c.txt', { line: 1 })).toBe(editorOf(other));
    openFile.mockResolvedValueOnce(false);
    expect(await panel._openLocation('/repo/d.txt')).toBe(editorOf(panel));
    expect(panel.getContent()).toBe('here');
    expect(openFile).toHaveBeenLastCalledWith('/repo/d.txt', { line: undefined, column: undefined });
  });

  test('asks about unsaved changes first, and says why a file cannot be read', async () => {
    const panel = opened();
    editorOf(panel).type('changed');
    world.api.confirmUnsavedChanges.mockResolvedValueOnce('cancel');
    expect(await panel.openHere('/repo/b.txt')).toBeNull();
    world.api.confirmUnsavedChanges.mockResolvedValue('discard');
    world.api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'Denied' });
    world.api.readFileForPanel.mockResolvedValueOnce({ ok: false });
    world.api.readFileForPanel.mockResolvedValueOnce({ ok: true, content: 5 });
    world.api.readFileForPanel.mockRejectedValueOnce(new Error('Gone'));
    for (let i = 0; i < 4; i++) expect(await panel.openHere('/repo/b.txt')).toBeNull();
    expect(alerts).toEqual(['Denied', 'Could not open /repo/b.txt', 'Could not open /repo/b.txt', 'Gone']);
    // An older preload has no read of files: the panel says so.
    Reflect.deleteProperty(window.api, 'readFileForPanel');
    expect(await panel.openHere('/repo/b.txt')).toBeNull();
    expect(alerts.at(-1)).toBe('No readFileForPanel');
  });
});

describe('the links of a Markdown preview', () => {
  const link = (panel: ViewerPanel, href: string): HTMLAnchorElement => {
    const anchor = document.createElement('a');
    anchor.setAttribute('href', href);
    panel.previewEl.append(anchor);
    return anchor;
  };

  test('a click takes the link, never the window, and only in a Markdown file', async () => {
    const panel = opened('a.md', '# a', { storageKey: 'md', previewByDefault: true });
    const open = vi.spyOn(panel, 'openLink').mockResolvedValue(undefined);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link(panel, 'https://example.com').dispatchEvent(click);
    expect([click.defaultPrevented, open.mock.calls]).toEqual([true, [['https://example.com']]]);
    panel.previewEl.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(open).toHaveBeenCalledTimes(1);
    panel._onPreviewClick(
      unchecked<MouseEvent>({
        target: {},
        preventDefault: () => {
          throw new Error('no');
        },
      }),
    );
    open.mockRejectedValueOnce(new Error('Not opened'));
    open.mockRejectedValueOnce(new Error(''));
    link(panel, 'x.md').click();
    link(panel, 'y.md').click();
    await vi.waitFor(() => {
      expect(alerts).toEqual(['Not opened', 'Could not open the link.']);
    });
    const code = opened('a.js', 'x', {});
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    link(code, '#z').dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
  });

  test('goes to a section, the web address in the browser, and nothing for a link that names nothing', async () => {
    const panel = opened('a.md', '# One\n\ntext\n\n## Two words\n\nmore', { storageKey: 'md', previewByDefault: true });
    const [one, two] = exactly(2, unchecked<HTMLElement[]>([...panel.previewEl.querySelectorAll('h1, h2')]));
    panel.previewEl.getBoundingClientRect = () => new DOMRect(0, 10, 100, 100);
    one.getBoundingClientRect = () => new DOMRect(0, 10, 100, 20);
    two.getBoundingClientRect = () => new DOMRect(0, 90, 100, 20);
    await panel.openLink('#two-words');
    expect(panel.previewEl.scrollTop).toBe(80);
    await panel.openLink('#nowhere');
    expect(panel.previewEl.scrollTop).toBe(80);
    await panel.openLink('#');
    await panel.openLink('https://example.com/a');
    expect(world.api.openExternal).toHaveBeenCalledWith('https://example.com/a');
    await panel.openLink('');
    await panel.openLink(null);
    expect(world.api.resolveDocumentLink).not.toHaveBeenCalled();
  });

  test('finds a section by the id or the name an HTML anchor gives it, and none outside the preview', () => {
    const panel = opened('a.md', '<a name="here"></a>\n\n<div id="there">x</div>', { storageKey: 'md', previewByDefault: true });
    panel.previewEl.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    for (const element of panel.previewEl.querySelectorAll('[name], [id]')) unchecked<HTMLElement>(element).getBoundingClientRect = () => new DOMRect(0, 40, 10, 10);
    panel.showAnchor('here');
    expect(panel.previewEl.scrollTop).toBe(40);
    panel.previewEl.scrollTop = 0;
    panel.showAnchor('there');
    expect(panel.previewEl.scrollTop).toBe(40);
    panel.previewEl.scrollTop = 0;
    panel.showAnchor(undefined);
    panel.showAnchor('');
    panel.previewMode = false;
    panel.showAnchor('there');
    expect(panel.previewEl.scrollTop).toBe(0);
  });

  test('opens a file link, in the file manager for a folder or a file with no preview', async () => {
    const panel = opened('a.md', '# a', { storageKey: 'md' });
    world.api.resolveDocumentLink.mockResolvedValueOnce(null);
    await panel.openLink('missing.md');
    world.api.resolveDocumentLink.mockResolvedValueOnce({ directory: true, filePath: '/repo/docs' });
    await panel.openLink('docs');
    world.api.resolveDocumentLink.mockResolvedValueOnce({ viewable: false, filePath: '/repo/pic.bmp' });
    await panel.openLink('pic.bmp');
    expect(alerts).toEqual(['missing.md was not found']);
    expect(world.api.openPath).toHaveBeenCalledWith('/repo/docs');
    expect(world.api.revealFile).toHaveBeenCalledWith('/repo/pic.bmp');
    expect(world.api.resolveDocumentLink).toHaveBeenCalledWith('missing.md', '/repo/a.md');
  });

  test('stays in this file for a link to itself, at a line or at a section', async () => {
    const panel = opened('a.md', '# One\n\nline\nthree', { storageKey: 'md', previewByDefault: true });
    world.api.resolveDocumentLink.mockResolvedValueOnce({ viewable: true, filePath: '/repo/a.md', line: 3, column: 2 });
    await panel.openLink('a.md#L3');
    expect(panel.previewMode).toBe(false);
    expect(editorOf(panel).head).toBe(8);
    const anchor = vi.spyOn(panel, 'showAnchor');
    world.api.resolveDocumentLink.mockResolvedValueOnce({ viewable: true, filePath: '/repo/a.md' });
    await panel.openLink('a.md#one');
    expect(anchor).toHaveBeenCalledWith('one');
  });

  test('gives another file to the host for links, else to the way a file is opened, else opens it here', async () => {
    const openLinked = vi.fn().mockResolvedValue(undefined);
    const panel = makePanel({ openLinked, storageKey: 'md' });
    panel.open('a.md', '/repo/a.md', '# a');
    const target = { viewable: true, filePath: '/repo/b.md', line: 4, column: 1 };
    world.api.resolveDocumentLink.mockResolvedValue(target);
    openLinked.mockImplementationOnce(() => {
      panel.open('b.md', '/repo/b.md', '# b');
    });
    await panel.openLink('b.md#top');
    expect(openLinked).toHaveBeenCalledWith('/repo/b.md', { line: 4, column: 1, anchor: 'top' });
    const elsewhere = opened('c.md', '# c', { storageKey: 'md' });
    const showAnchor = vi.spyOn(elsewhere, 'showAnchor');
    openLinked.mockResolvedValueOnce(Object.assign(elsewhere, { filePath: '/repo/e.md' }));
    world.api.resolveDocumentLink.mockResolvedValueOnce({ viewable: true, filePath: '/repo/e.md' });
    await panel.openLink('e.md#there');
    expect(showAnchor).toHaveBeenCalledWith('there');
    const openFile = vi.fn().mockResolvedValue(undefined);
    const second = makePanel({ openFile, storageKey: 'md' });
    second.open('a.md', '/repo/a.md', '# a');
    openFile.mockImplementationOnce(() => {
      second.open('b.md', '/repo/b.md', '# b');
    });
    await second.openLink('b.md');
    expect(openFile).toHaveBeenCalledWith('/repo/b.md', { line: 4, column: 1 });
    const third = makePanel({ storageKey: 'md' });
    third.open('a.md', '/repo/a.md', '# a');
    world.api.readFileForPanel.mockResolvedValue({ ok: true, content: '# b\n\n## Sub' });
    await third.openLink('b.md');
    expect(third.filePath).toBe('/repo/b.md');
  });

  test('forgets a link whose file changed while it was being resolved, and does not scroll a panel on another file', async () => {
    const panel = opened('a.md', '# a', { storageKey: 'md' });
    let answer: (value: unknown) => void = () => {};
    world.api.resolveDocumentLink.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const pending = panel.openLink('b.md');
    panel.open('z.md', '/repo/z.md', '# z');
    answer({ viewable: true, filePath: '/repo/b.md' });
    await pending;
    expect(panel.filePath).toBe('/repo/z.md');
    const openLinked = vi.fn().mockResolvedValue(opened('q.md', '# q'));
    const hosted = makePanel({ openLinked, storageKey: 'md' });
    hosted.open('a.md', '/repo/a.md', '# a');
    world.api.resolveDocumentLink.mockResolvedValueOnce({ viewable: true, filePath: '/repo/b.md' });
    const scroll = vi.spyOn(hosted, 'showAnchor');
    await hosted.openLink('b.md');
    expect(scroll).not.toHaveBeenCalled();
  });
});

describe('the find bars', () => {
  test('open the editor find bar, with the replace field when asked, and tell whether they could', () => {
    const search = vi.fn(() => true);
    Object.assign(window, { cmOpenSearch: search });
    const panel = opened();
    expect(panel.openFind()).toBe(true);
    expect(panel.openFind({ replace: true })).toBe(true);
    expect(search.mock.calls.map((call: unknown[]) => call[1])).toEqual([{ replace: false }, { replace: true }]);
    world.without('cmOpenSearch');
    expect(panel.openFind()).toBe(false);
    expect(makePanel().openFind()).toBe(false);
  });

  test('search the rendered text in a Markdown or JSON preview, and leave it for the editor to replace', () => {
    const panel = opened('a.md', '# a', { storageKey: 'md', previewByDefault: true });
    expect(panel.openFind()).toBe(true);
    expect(world.finds).toHaveLength(1);
    expect(nth(world.finds, 0).log).toEqual(['open']);
    panel.openFind();
    expect(world.finds).toHaveLength(1);
    nth(world.finds, 0).options.onReplaceInSource();
    expect([panel.previewMode, nth(world.finds, 0).log.at(-1)]).toEqual([false, 'close:false']);
  });

  test('cannot search a preview in a page without the preview find bar or in an HTML preview', () => {
    world.without('cmCreatePreviewFind');
    const panel = opened('a.md', '# a', { storageKey: 'md', previewByDefault: true });
    expect(panel._canFindInPreview()).toBe(false);
    expect(panel.openFind()).toBe(true);
    expect(panel.previewMode).toBe(false);
    const html = opened('a.html', '<p>x</p>');
    expect(html._canFindInPreview()).toBe(false);
    expect(makePanel()._canFindInPreview()).toBe(false);
  });

  test('take the keys of the editor from the preview and from the page', () => {
    const search = vi.fn(() => true);
    const keys = vi.fn(() => true);
    Object.assign(window, { cmOpenSearch: search, cmRunEditorKeys: keys });
    const panel = opened('a.md', '# a', { storageKey: 'md', previewByDefault: true });
    const event = new KeyboardEvent('keydown', { key: 'g' });
    expect(panel.runFindKey('find', event)).toBe(true);
    expect(panel.runFindKey('replace', event)).toBe(true);
    expect(panel.previewMode).toBe(false);
    expect(search).toHaveBeenCalledTimes(1);
    panel._togglePreview();
    expect(panel.runFindKey('next', event)).toBe(true);
    expect(panel.runFindKey('previous', event)).toBe(true);
    expect(nth(world.finds, 0).log.slice(-2)).toEqual(['next:1', 'next:-1']);
    expect(panel.runFindKey('gotoLine', event)).toBe(true);
    expect(panel.previewMode).toBe(false);
    expect(keys).toHaveBeenCalledWith(editorOf(panel), event);
    panel._togglePreview();
    expect(panel.runFindKey('symbol', event)).toBe(true);
    panel._togglePreview();
    world.without('cmCreatePreviewFind');
    expect(panel.runFindKey('next', event)).toBe(false);
    expect(panel.previewMode).toBe(true);
    world.without('cmRunEditorKeys');
    panel._setPreview(false);
    expect(panel.runFindKey('next', event)).toBe(false);
    expect(makePanel().runFindKey('find', event)).toBe(false);
  });
});
