// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file in a window of its own (file-window.tsx): what the window shows for a file that reads, one that is gone
// but has a draft, one that opens in its default application, and one that cannot be read.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface FakePanelOptions {
  onSave(path: string, content: string, options?: { create: boolean }): Promise<unknown>;
  openLinked(path: string): Promise<void>;
  [key: string]: unknown;
}

const made = vi.hoisted(() => ({
  panels: [] as { host: HTMLElement; options: FakePanelOptions; calls: unknown[][]; toolbar: { el: HTMLElement; setTitle(t: string): void; setPath(p: string): void } }[],
  unsupported: false,
  noControls: false,
}));

vi.mock('./viewer-panel', () => ({
  ViewerPanel: class {
    calls: unknown[][] = [];
    toolbar: { el: HTMLElement; setTitle(t: string): void; setPath(p: string): void };
    constructor(host: HTMLElement, options: FakePanelOptions) {
      const el = document.createElement('div');
      el.className = 'viewer-toolbar';
      const controls = document.createElement('div');
      controls.className = 'viewer-toolbar-controls';
      if (!made.noControls) el.append(controls);
      this.toolbar = {
        el,
        setTitle: (title) => {
          this.calls.push(['title', title]);
        },
        setPath: (path) => {
          this.calls.push(['path', path]);
        },
      };
      made.panels.push({ host, options, calls: this.calls, toolbar: this.toolbar });
    }
    open(...args: unknown[]): void {
      this.calls.push(['open', ...args]);
    }
  },
}));
vi.mock('./file-actions', () => ({ openUnsupportedFile: () => Promise.resolve(made.unsupported) }));

import { startFileWindow } from './file-window';
import { nth } from '../../../../testing/test-dom';

interface Api {
  saveFileForPanel: ReturnType<typeof vi.fn>;
  openFileWindow: ReturnType<typeof vi.fn>;
  readFileForPanel: ReturnType<typeof vi.fn>;
  getDraft?: ReturnType<typeof vi.fn>;
}
let api: Api;

function buildPage(search: string, withPin = true): void {
  window.history.replaceState(null, '', `/file-window.html${search}`);
  const host = document.createElement('div');
  host.id = 'file-window';
  document.body.append(host);
  if (withPin) {
    const pin = document.createElement('button');
    pin.id = 'tool-window-pin';
    document.body.append(pin);
  }
}

beforeEach(() => {
  made.panels.length = 0;
  made.unsupported = false;
  made.noControls = false;
  api = {
    saveFileForPanel: vi.fn().mockResolvedValue({ ok: true }),
    openFileWindow: vi.fn().mockResolvedValue(true),
    readFileForPanel: vi.fn().mockResolvedValue({ ok: true, content: 'text' }),
  };
  Object.defineProperty(window, 'api', { configurable: true, value: api });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  document.title = '';
});

const panel = () => nth(made.panels, 0);
const message = (): string | null => document.querySelector('.file-window-message')?.textContent ?? null;

describe('a file that reads', () => {
  test('is opened in a panel with the page title, the pin in its toolbar, and the file window keys for saving and linking', async () => {
    buildPage('?file=%2Frepo%2Fnotes.md');
    await startFileWindow();
    expect(document.title).toBe('notes.md');
    expect(api.readFileForPanel).toHaveBeenCalledWith('/repo/notes.md');
    expect(panel().calls).toEqual([['open', 'notes.md', '/repo/notes.md', 'text', { ok: true, content: 'text' }]]);
    expect(panel().toolbar.el.querySelector('.viewer-toolbar-controls #tool-window-pin')).not.toBeNull();
    expect(panel().options).toMatchObject({ copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true });
    await panel().options.onSave('/repo/notes.md', 'new', { create: true });
    expect(api.saveFileForPanel).toHaveBeenCalledWith('/repo/notes.md', 'new', { create: true });
    await panel().options.openLinked('/repo/other.md');
    expect(api.openFileWindow).toHaveBeenCalledWith('/repo/other.md');
    expect(message()).toBeNull();
  });

  test('is opened with an empty text when the answer has none', async () => {
    buildPage('?file=C%3A%5Cdocs%5Cnotes.md');
    api.readFileForPanel.mockResolvedValue({ ok: true });
    await startFileWindow();
    expect(document.title).toBe('notes.md');
    expect(nth(panel().calls, 0).slice(0, 4)).toEqual(['open', 'notes.md', 'C:\\docs\\notes.md', '']);
  });

  test('has no pin to move when the page has none, and a toolbar without a controls row takes it', async () => {
    buildPage('?file=%2Fa.txt', false);
    await startFileWindow();
    expect(document.querySelector('#tool-window-pin')).toBeNull();
    cleanup();
    document.body.replaceChildren();
    made.panels.length = 0;
    buildPage('?file=%2Fa.txt');
    made.noControls = true;
    await startFileWindow();
    expect(panel().toolbar.el.querySelector('#tool-window-pin')).not.toBeNull();
    expect(panel().toolbar.el.querySelector('.viewer-toolbar-controls')).toBeNull();
  });
});

describe('a file that does not open', () => {
  test('keeps the unsaved text of a file that is gone, to be saved again', async () => {
    buildPage('?file=%2Frepo%2Fgone.md');
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'ENOENT' });
    api.getDraft = vi.fn().mockReturnValue({ base: 'what it was' });
    await startFileWindow();
    expect(api.getDraft).toHaveBeenCalledWith('/repo/gone.md');
    expect(panel().calls).toEqual([['open', 'gone.md', '/repo/gone.md', 'what it was', { missing: true }]]);
    expect(message()).toBeNull();
  });

  test('does not look for a draft of a file that was read', async () => {
    buildPage('?file=%2Frepo%2Fa.md');
    api.getDraft = vi.fn();
    await startFileWindow();
    expect(api.getDraft).not.toHaveBeenCalled();
  });

  test('says the file opened in its default application when it has no preview', async () => {
    buildPage('?file=%2Frepo%2Fa.bin');
    api.readFileForPanel.mockResolvedValue({ ok: false, code: 'PREVIEW_UNAVAILABLE' });
    made.unsupported = true;
    await startFileWindow();
    expect(panel().calls).toEqual([
      ['title', 'a.bin'],
      ['path', '/repo/a.bin'],
    ]);
    expect(message()).toBe('This file has no preview here: it opened in its default application.');
  });

  test('says why a file cannot be read, with the error or with the usual words', async () => {
    buildPage('?file=%2Frepo%2Fa.md');
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'Permission denied' });
    await startFileWindow();
    expect(panel().calls).toEqual([
      ['title', 'a.md'],
      ['path', '/repo/a.md'],
    ]);
    expect(message()).toBe('Permission denied');
    cleanup();
    document.body.replaceChildren();
    made.panels.length = 0;
    buildPage('?file=%2Frepo%2Fa.md');
    api.readFileForPanel.mockResolvedValue(null);
    await startFileWindow();
    expect(message()).toBe('Unable to open the file.');
  });

  test('says the error of a read that fails, and names a window without a file "File"', async () => {
    buildPage('');
    api.readFileForPanel.mockRejectedValue(new Error('Bridge down'));
    await startFileWindow();
    expect(document.title).toBe('File');
    expect(api.readFileForPanel).toHaveBeenCalledWith('');
    expect(message()).toBe('Bridge down');
  });
});
