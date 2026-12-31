// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Making a terminal: the xterm the manager builds (its options, add-ons and handlers), what the program inside can ask of the
// app (OSC 52 clipboard, OSC 7 folder), the links in its output, its find bar, and how it is wired to the PTY. xterm is a fake.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FakeTerminal, apiCalls, installTerminalWorld, log, removeTerminalWorld } from '../../../testing/terminal-world';
import { askedOf, resetNeighbours, state } from '../../../testing/terminal-neighbours';
import { need } from '../../../testing/need-value';

vi.mock('../views/grid/grid-view', async () => (await import('../../../testing/terminal-neighbours')).gridView());
vi.mock('../app/shell/core', async () => (await import('../../../testing/terminal-neighbours')).core());
vi.mock('../app/shell/activity', async () => (await import('../../../testing/terminal-neighbours')).activity());
vi.mock('../views/plans/controller', async () => (await import('../../../testing/terminal-neighbours')).plans());
vi.mock('../app/shell/open-session', async () => (await import('../../../testing/terminal-neighbours')).openSession());
vi.mock('../app/shell/running', async () => (await import('../../../testing/terminal-neighbours')).running());
vi.mock('../views/genui/open', async () => (await import('../../../testing/terminal-neighbours')).genui());
vi.mock('../views/files/file-panel', async () => (await import('../../../testing/terminal-neighbours')).filePanel());
vi.mock('../views/session-window/session-window', async () => (await import('../../../testing/terminal-neighbours')).sessionWindow());
vi.mock('../views/task-runner/task-runner', async () => (await import('../../../testing/terminal-neighbours')).taskRunner());
vi.mock('../views/tiles/tile-view', async () => (await import('../../../testing/terminal-neighbours')).tiles());
vi.mock('../views/project-page/routing', async () => (await import('../../../testing/terminal-neighbours')).routing());
vi.mock('../app/nav/note-screen', async () => (await import('../../../testing/terminal-neighbours')).navBack());
vi.mock('../views/commands/CommandPalette', async () => (await import('../../../testing/terminal-neighbours')).palette());
vi.mock('../views/prompt-improver/PromptImproverMain', async () => (await import('../../../testing/terminal-neighbours')).improver());
vi.mock('../views/projects/helpers-island', async () => (await import('../../../testing/terminal-neighbours')).helpers());

import { app, openSessions, sessionMap } from '../app/shell/state';
import { createTerminalEntry } from './terminal-manager';
import type { TerminalSession } from './terminal-manager';
import { setPageGpu } from './terminal-gpu';
import { DEFAULT_TERMINAL_THEME, setTerminalTheme } from './terminal-themes';
import type { GpuBudget } from './terminal-gpu';
import type { FakeLink } from '../../../testing/terminal-world';
import { wireTerminal } from '../app/wire/terminal';

wireTerminal();

/** The test's window, kept: some tests stub the global away. */
const win: object = window;

let gpuCalls: string[];

function install(results: Record<string, unknown> = {}) {
  installTerminalWorld({ results });
  resetNeighbours();
  openSessions.clear();
  sessionMap().clear();
  app.activeSessionId = null;
  localStorage.clear();
  gpuCalls = [];
  const budget: GpuBudget = {
    register: (id) => {
      gpuCalls.push(`register ${id}`);
    },
    unregister: (id) => {
      gpuCalls.push(`unregister ${id}`);
    },
    touch() {},
    rekey() {},
    hold() {},
    active: () => [],
  };
  setPageGpu(budget);
}

const session = (patch: Partial<TerminalSession> = {}): TerminalSession => ({ sessionId: 's1', projectPath: '/work/demo', ...patch });

/** Makes a terminal and returns it with the fake xterm behind it. */
function make(patch: Partial<TerminalSession> = {}) {
  const entry = createTerminalEntry(session(patch));
  const terminal = need(FakeTerminal.all.at(-1), 'fake terminal');
  return { entry, terminal };
}

beforeEach(() => install());
afterEach(() => {
  for (const entry of [...openSessions.values()]) entry.terminal.dispose();
  openSessions.clear();
  setPageGpu(undefined);
  Reflect.deleteProperty(win, 'AppTheme');
  removeTerminalWorld();
  vi.restoreAllMocks();
});

/** A line of the terminal's buffer that reads `text`, and the cell it fills. */
function fakeLine(text: string, length: number) {
  const cell = () => ({
    chars: '',
    getWidth: () => 1,
    getChars() {
      return this.chars;
    },
  });
  const line = {
    isWrapped: false,
    length,
    getCell: (x: number, c = cell()) => {
      c.chars = text[x] ?? '';
      return c;
    },
  };
  return { cell, line };
}

describe('the terminal that is made', () => {
  test('lives in a container of the terminals area, in the open sessions, and is told to the other parts', () => {
    const { entry, terminal } = make();
    expect(entry.element.className).toBe('terminal-container');
    expect(entry.element.parentElement?.id).toBe('terminals');
    expect(openSessions.get('s1')).toBe(entry);
    expect(entry.closed).toBe(false);
    expect(entry.terminal).toBe(terminal);
    expect(askedOf('beginTerminalReplay')).toHaveLength(1);
    expect(gpuCalls).toEqual(['register s1']);
    expect(terminal.element?.parentElement).toBe(entry.element);
    expect(terminal.unicode.activeVersion).toBe('15');
    expect(entry.element.style.backgroundColor).not.toBe('');
  });

  test('has the options the app wants: rows, size, theme, contrast, scrollback and the link handler', () => {
    const { terminal } = make();
    expect(terminal.options).toMatchObject({ scrollback: 10000, convertEol: true, allowProposedApi: true, cursorBlink: false, macOptionClickForcesSelection: true, minimumContrastRatio: 1 });
    expect(terminal.options.fontSize).toBe(12);
    expect(terminal.options.rows).toBe(24);
    expect(terminal.options.theme).toBeTruthy();
    expect(String(terminal.options.fontFamily)).toContain('Menlo');
  });

  test('loads the fit, links, search, graphemes, zoom and clean-up add-ons, and the key handler and find bar are in place', () => {
    const { entry, terminal } = make();
    expect(terminal.addons.map((addon) => addon.name)).toContain('FitAddon');
    expect(terminal.addons.length).toBeGreaterThanOrEqual(6);
    expect(entry.fitAddon).toBe(terminal.addons.find((addon) => addon.name === 'FitAddon'));
    expect(entry.searchAddon).toBe(terminal.addons.find((addon) => addon.name === 'SearchAddon'));
    expect(terminal.keyHandler).not.toBeNull();
    expect(entry.element.querySelector('.terminal-find-host')).not.toBeNull();
    expect(terminal.linkProviders).toHaveLength(2);
  });

  test('a terminal under an app theme takes its colours and keeps text readable', () => {
    const palette = { background: '#101010', foreground: '#eee' };
    Reflect.set(win, 'AppTheme', { terminalPalette: () => palette, color: (value: string, property: string) => `themed(${value},${property})` });
    setTerminalTheme(palette);
    try {
      const { entry, terminal } = make();
      expect(terminal.options.minimumContrastRatio).toBe(4.5);
      expect(terminal.options.theme).toBe(palette);
      expect(entry.element.style.backgroundColor).toBe('rgb(16, 16, 16)');
    } finally {
      setTerminalTheme(DEFAULT_TERMINAL_THEME);
    }
  });
});

describe('what the program inside can ask', () => {
  test('OSC 52 puts the text on the clipboard through the main process, and answers a read-back with silence', () => {
    const { terminal } = make();
    const osc = need(terminal.osc.get(52), 'OSC 52');
    expect(osc('c;aGVsbG8=')).toBe(true);
    expect(apiCalls('writeClipboard')).toEqual([['hello']]);
    expect(osc('c;?')).toBe(true);
    expect(osc('c;')).toBe(true);
    expect(apiCalls('writeClipboard')).toHaveLength(1);
    expect(osc('c;***')).toBe(false);
  });

  test('a clipboard the main process cannot write is no error', async () => {
    install({ writeClipboard: () => Promise.reject(new Error('no clipboard')) });
    const { terminal } = make();
    expect(need(terminal.osc.get(52), 'OSC 52')('c;aGk=')).toBe(true);
    await Promise.resolve();
  });

  test('OSC 7 gives the working folder of a file URL, with a Windows drive, and ignores everything else', () => {
    const { entry, terminal } = make();
    const osc = need(terminal.osc.get(7), 'OSC 7');
    expect(osc('file://host/home/me/my%20work')).toBe(true);
    expect(entry.cwd).toBe('/home/me/my work');
    expect(osc('file:///C:/Users/me')).toBe(true);
    expect(entry.cwd).toBe('C:/Users/me');
    expect(osc('file:///d:\\tmp')).toBe(true);
    expect(entry.cwd).toBe('d:/tmp');
    expect(osc('https://example.test/x')).toBe(false);
    expect(entry.cwd).toBe('d:/tmp');
  });

  test('a folder with a control character, a bad escape or no URL at all is not taken', () => {
    const { entry, terminal } = make();
    const osc = need(terminal.osc.get(7), 'OSC 7');
    expect(osc('file:///tmp/a%0Ab')).toBe(true);
    expect(osc('file:///tmp/%E0%A4%A')).toBe(true);
    expect(osc('not a url')).toBe(true);
    expect(entry.cwd).toBeUndefined();
  });
});

describe('wired to the PTY', () => {
  test('sends what is typed to the session, under its id as it is now, and never the focus reports', () => {
    const { entry, terminal } = make();
    terminal.type('ls\r');
    terminal.type('\x1b[I');
    terminal.type('\x1b[O');
    entry.session = { ...entry.session, sessionId: 'real-id' };
    terminal.type('x');
    expect(apiCalls('sendInput')).toEqual([
      ['s1', 'ls\r'],
      ['real-id', 'x'],
    ]);
  });

  test('tells the main process the new size, except for a shadow terminal that draws nothing', () => {
    const { entry, terminal } = make();
    terminal.resize(100, 40);
    entry.shadow = true;
    terminal.resize(90, 30);
    expect(apiCalls('resizeTerminal')).toEqual([['s1', 100, 40]]);
  });

  test('a new title is kept, and the window title follows it only for the session in front', () => {
    const { entry, terminal } = make();
    terminal.title('first');
    expect(entry.ptyTitle).toBe('first');
    expect(askedOf('updatePtyTitle')).toHaveLength(0);
    app.activeSessionId = 's1';
    terminal.title('second');
    expect(entry.ptyTitle).toBe('second');
    expect(askedOf('updatePtyTitle')).toHaveLength(1);
  });

  test('the tail kept for the next start is shown when a new PTY will resume the session, and not when one is running', () => {
    localStorage.setItem('terminalHistory.v1', JSON.stringify({ s1: { text: 'earlier output', savedAt: 1 } }));
    const fresh = make();
    expect(fresh.terminal.written.join('')).toContain('earlier output');
    expect(fresh.entry.historyRestored).toBe(true);
    install();
    localStorage.setItem('terminalHistory.v1', JSON.stringify({ s1: { text: 'earlier output', savedAt: 1 } }));
    app.activePtyIds = new Set(['s1']);
    const running = make();
    expect(running.terminal.written).toEqual([]);
    expect(running.entry.historyRestored).toBeUndefined();
    app.activePtyIds = new Set();
    install();
    const none = make();
    expect(none.terminal.written).toEqual([]);
  });
});

describe('the find bar', () => {
  test("opens from the entry, searches with the app's match colours, and closes giving the focus back", () => {
    const { entry } = make();
    act(() => entry.openSearchBar());
    const input = need(entry.element.querySelector<HTMLInputElement>('.terminal-find-host input'), 'find field');
    fireEvent.change(input, { target: { value: 'needle' } });
    const search = need(
      log.find((item) => item[0] === 'findNext'),
      'search',
    );
    expect(search[1]).toBe('needle');
    expect(search[2]).toMatchObject({ decorations: { matchBackground: '#515C6A', activeMatchBackground: '#EAA549' } });
    act(() => entry.closeSearchBar());
    expect(log.some((item) => item[0] === 'focus')).toBe(true);
  });

  test('the match colours follow the app theme when the terminal does', () => {
    Reflect.set(win, 'AppTheme', { terminalPalette: () => ({ background: '#101010' }), color: (value: string, property: string) => `themed(${value},${property})` });
    const { entry } = make();
    act(() => entry.openSearchBar());
    fireEvent.change(need(entry.element.querySelector<HTMLInputElement>('.terminal-find-host input'), 'find field'), { target: { value: 'x' } });
    expect(
      need(
        log.find((item) => item[0] === 'findNext'),
        'search',
      )[2],
    ).toMatchObject({ decorations: { matchBackground: 'themed(#515C6A,backgroundColor)' } });
  });

  test('Ctrl+F in the terminal opens it', () => {
    const { entry, terminal } = make();
    act(() => {
      terminal.key({ key: 'f', ctrlKey: true });
    });
    expect(need(entry.element.querySelector<HTMLElement>('.find-widget'), 'bar').style.display).toBe('flex');
  });
});

describe('links in the output', () => {
  const handlerOf = (terminal: FakeTerminal) => need(terminal.options.linkHandler, 'link handler');
  const event = { clientX: 50, clientY: 60 };
  /** The handler gives nothing back to wait for: what it started is let finish. */
  const started = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

  test('a web address opens in the browser', async () => {
    const { terminal } = make();
    handlerOf(terminal).activate(event, 'https://example.test/page');
    await started();
    expect(apiCalls('openExternal')).toEqual([['https://example.test/page']]);
  });

  test('an address that cannot be opened is reported, not thrown', async () => {
    install({ openExternal: () => Promise.reject(new Error('blocked')) });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { terminal } = make();
    handlerOf(terminal).activate(event, 'https://example.test/page');
    await started();
    expect(warn).toHaveBeenCalledWith('[terminal] Could not open link:', expect.any(Error));
  });

  test('a link to a generated interface opens its dialog for the session as it is now', async () => {
    const { entry, terminal } = make();
    entry.session = { ...entry.session, sessionId: 'moved' };
    handlerOf(terminal).activate(event, 'axiboard-ui://aB3dE6gH9j');
    await started();
    expect(askedOf('openGenUiDialog')).toEqual([[{ id: 'aB3dE6gH9j', sessionId: 'moved' }]]);
  });

  test('a file reference is looked up with the folder it was printed in, and opens in the files panel', async () => {
    state.project = { project: { root: '/work', folders: [{ path: '/work/api' }, { path: '/work/web' }] } };
    install({ resolveTerminalFiles: () => [{ filePath: '/work/src/app.ts', line: 3 }] });
    state.project = { project: { root: '/work', folders: [{ path: '/work/api' }] } };
    const { entry, terminal } = make();
    entry.cwd = '/work/src';
    handlerOf(terminal).activate(event, 'src/app.ts:3');
    await started();
    expect(apiCalls('resolveTerminalFiles')).toEqual([[['src/app.ts:3'], { cwd: '/work/src', projectRoot: '/work', folders: ['/work/api'] }]]);
    expect(askedOf('openFileInPanel')).toEqual([['s1', '/work/src/app.ts', { filePath: '/work/src/app.ts', line: 3 }]]);
  });

  test('with no project for the session, the file is looked up from its own folder', async () => {
    install({ resolveTerminalFiles: () => [null] });
    const { terminal } = make();
    handlerOf(terminal).hover(event, 'src/app.ts');
    await started();
    expect(apiCalls('resolveTerminalFiles')[0]?.[1]).toEqual({ cwd: '/work/demo', projectRoot: null, folders: [] });
    expect(askedOf('openFileInPanel')).toEqual([]);
  });

  test('a file in several places asks which one, in a menu that works from the keyboard', async () => {
    const choices = [
      { label: 'api', filePath: '/work/api/a.ts', line: 1 },
      { label: 'web', filePath: '/work/web/a.ts' },
    ];
    install({ resolveTerminalFiles: () => [{ choices }] });
    const { terminal } = make();
    handlerOf(terminal).activate({ clientX: 0, clientY: 0 }, 'a.ts');
    await started();
    const menu = need(document.querySelector<HTMLElement>('.ctx-menu.terminal-file-choices'), 'choice menu');
    const rows = [...menu.querySelectorAll<HTMLElement>('.ctx-item')];
    expect(rows.map((row) => row.title)).toEqual(['/work/api/a.ts:1', '/work/web/a.ts']);
    expect(rows.every((row) => row.tabIndex === 0 && row.getAttribute('role') === 'button')).toBe(true);
    expect(document.activeElement).toBe(rows[0]);
    expect(menu.style.left).toBe('20px');
    fireEvent.keyDown(need(rows[1], 'second row'), { key: ' ' });
    expect(askedOf('openFileInPanel')).toEqual([['s1', '/work/web/a.ts', choices[1]]]);
  });

  test('a choice with no label gets a row with its hint alone', async () => {
    const choices = [{ filePath: '/work/api/a.ts' }, { filePath: '/work/web/a.ts' }];
    install({ resolveTerminalFiles: () => [{ choices }] });
    const { terminal } = make();
    handlerOf(terminal).activate({ clientX: 0, clientY: 0 }, 'a.ts');
    await started();
    const rows = [...document.querySelectorAll<HTMLElement>('.terminal-file-choices .ctx-item')];
    expect(rows.map((row) => row.querySelector('.ctx-label')?.textContent)).toEqual(['', '']);
  });

  test('the menu opens where the click was, and other keys on a row do nothing', async () => {
    const choices = [
      { label: 'api', filePath: '/work/api/a.ts' },
      { label: 'web', filePath: '/work/web/a.ts' },
    ];
    install({ resolveTerminalFiles: () => [{ choices }] });
    const { terminal } = make();
    handlerOf(terminal).activate({ clientX: 33, clientY: 44 }, 'a.ts');
    await started();
    const rows = [...document.querySelectorAll<HTMLElement>('.terminal-file-choices .ctx-item')];
    fireEvent.keyDown(need(rows[0], 'row'), { key: 'a' });
    fireEvent.keyDown(need(rows[0], 'row'), { key: 'Enter' });
    expect(askedOf('openFileInPanel')).toHaveLength(1);
  });

  test('leaving the terminal, scrolling, resizing and losing the window focus all put the hint away', async () => {
    const { entry, terminal } = make();
    handlerOf(terminal).hover(event, 'https://example.test/x');
    await started();
    entry.element.dispatchEvent(new MouseEvent('mouseleave'));
    entry.element.dispatchEvent(new WheelEvent('wheel'));
    window.dispatchEvent(new Event('blur'));
    for (const handler of terminal.handlers.scroll) handler();
    terminal.resize(70, 20);
    expect(document.querySelector('.terminal-link-tooltip')).toBeNull();
  });

  test('the show_ui link of the output opens its dialog and hides the hint', () => {
    const { terminal } = make();
    const text = 'Shown: axiboard-ui://aB3dE6gH9j';
    const { cell, line } = fakeLine(text, 60);
    terminal.buffer.active = { viewportY: 0, baseY: 0, length: 1, getLine: (y: number) => (y === 0 ? line : undefined), getNullCell: cell };
    terminal.cols = 60;
    const genUi = need(terminal.linkProviders.at(1), 'show_ui provider');
    let links: FakeLink[] | undefined;
    genUi.provideLinks(1, (found) => {
      links = found;
    });
    need(links?.at(0), 'link').activate({}, 'x');
    expect(askedOf('openGenUiDialog')).toEqual([[{ id: 'aB3dE6gH9j', sessionId: 's1' }]]);
  });
});

describe('the file references of the output', () => {
  test('a path in the output is a link that opens in the files panel, for the session as it is now', async () => {
    install({ resolveTerminalFiles: () => [{ filePath: '/work/src/app.ts', line: 3 }] });
    const { entry, terminal } = make();
    const text = 'see src/app.ts:3 now';
    const { cell, line } = fakeLine(text, 40);
    terminal.buffer.active = { viewportY: 0, baseY: 0, length: 1, getLine: (y: number) => (y === 0 ? line : undefined), getNullCell: cell };
    terminal.cols = 40;
    entry.session = { ...entry.session, sessionId: 'moved' };
    const files = need(terminal.linkProviders.at(0), 'file provider');
    let links: FakeLink[] = [];
    await files.provideLinks(1, (found) => {
      links = found ?? [];
    });
    expect(links.map((link) => link.text)).toEqual(['src/app.ts:3']);
    await need(links.at(0), 'link').activate({ clientX: 1, clientY: 1 });
    expect(askedOf('openFileInPanel')).toEqual([['moved', '/work/src/app.ts', { filePath: '/work/src/app.ts', line: 3 }]]);
  });

  test('Shift+Enter in the terminal sends the newline to the session as it is now', () => {
    const { entry, terminal } = make();
    entry.session = { ...entry.session, sessionId: 'moved' };
    terminal.key({ key: 'Enter', shiftKey: true });
    expect(apiCalls('sendInput')).toEqual([['moved', '\x1b[13;2u']]);
  });
});

describe('taking it away', () => {
  test('disposing the xterm puts away its links, handlers, tooltip and find bar', () => {
    const { entry, terminal } = make();
    terminal.dispose();
    expect(terminal.disposed).toBe(1);
    expect(entry.element.querySelector('.terminal-find-host')).toBeNull();
    expect(log.filter((item) => item[0] === 'linkProvider.dispose')).toHaveLength(2);
    expect(log.filter((item) => item[0] === 'osc.dispose')).toHaveLength(1);
    entry.element.dispatchEvent(new MouseEvent('mouseleave'));
  });
});
