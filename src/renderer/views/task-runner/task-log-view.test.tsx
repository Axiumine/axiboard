// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal of a task's log (task-log-view.ts): made with the page's WebGL budget and not one of its own, taken down
// when the log is left (the context goes back to the budget), and the output it keeps to compare with what main kept.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  class FakeAddon { activate = vi.fn(); dispose = vi.fn(); }
  class Terminal {
    unicode = { activeVersion: '' };
    open = vi.fn(); write = vi.fn(); dispose = vi.fn(); loadAddon = vi.fn(); onData = vi.fn(); onResize = vi.fn();
  }
  const gpu = { register: vi.fn(), unregister: vi.fn(), present: true };
  return { FakeAddon, Terminal, gpu };
});
vi.mock('@xterm/xterm', () => ({ Terminal: h.Terminal }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: h.FakeAddon }));
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: h.FakeAddon }));
vi.mock('@xterm/addon-unicode-graphemes', () => ({ UnicodeGraphemesAddon: h.FakeAddon }));
vi.mock('../../terminal/terminal-themes', () => ({ terminalTheme: () => ({ background: '#101010' }), terminalContrast: () => 4.5 }));
vi.mock('../../terminal/terminal-zoom', () => ({
  terminalFontSize: () => 13,
  terminalInitialRows: () => 24,
  createTerminalZoomAddon: () => ({ activate() {}, dispose() {} }),
}));
vi.mock('../../terminal/platform', () => ({ platformIsMac: () => false }));
vi.mock('../../terminal/terminal-gpu', () => ({ pageGpu: () => (h.gpu.present ? h.gpu : undefined) }));

import { createTaskLogView, disposeTaskLog, taskLogViews, writeTaskOutput } from './task-log-view';

beforeEach(() => {
  vi.clearAllMocks();
  h.gpu.present = true;
  taskLogViews.clear();
  document.body.innerHTML = '<div id="terminals"></div>';
});

describe('a log terminal and the WebGL budget', () => {
  it('is given to the page budget under an id of its own, and has no WebGL addon of its own', () => {
    const entry = createTaskLogView('/p', 'dev');
    expect(h.gpu.register).toHaveBeenCalledWith(`task:${entry.key}`, entry.terminal, entry.element);
    // Fit, links, unicode and the zoom: the WebGL addon is the budget's to load.
    expect(entry.terminal.loadAddon).toHaveBeenCalledTimes(4);
  });

  it('gives the context back, disposes the terminal and takes its element and its entry away when the log is taken down; an unknown log is nothing', () => {
    const entry = createTaskLogView('/p', 'dev');
    disposeTaskLog(entry.key);
    expect(h.gpu.unregister).toHaveBeenCalledWith(`task:${entry.key}`, entry.terminal);
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
    expect(entry.element.isConnected).toBe(false);
    expect(taskLogViews.has(entry.key)).toBe(false);
    disposeTaskLog(entry.key);
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
    expect(createTaskLogView('/p', 'dev')).not.toBe(entry);
  });

  it('a page without a budget draws without WebGL, and is taken down all the same', () => {
    h.gpu.present = false;
    const entry = createTaskLogView('/p', 'plain');
    disposeTaskLog(entry.key);
    expect(h.gpu.register).not.toHaveBeenCalled();
    expect(h.gpu.unregister).not.toHaveBeenCalled();
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('writeTaskOutput', () => {
  it('writes the output and keeps of it no more than main keeps, the last of it', () => {
    const entry = createTaskLogView('/p', 'dev');
    writeTaskOutput(entry, `head${'a'.repeat(200 * 1024)}`);
    writeTaskOutput(entry, `${'b'.repeat(100 * 1024)}tail`);
    expect(entry.outputMirror).toHaveLength(256 * 1024);
    expect(entry.outputMirror.endsWith('btail')).toBe(true);
    expect(entry.outputMirror.startsWith('head')).toBe(false);
    expect(entry.terminal.write).toHaveBeenCalledTimes(2);
  });
});
