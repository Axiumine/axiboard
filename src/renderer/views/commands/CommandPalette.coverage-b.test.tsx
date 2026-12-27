// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette's view (CommandPalette.tsx), second part: commands.html's window (its address, the session's
// busy and waiting events, newer docs), the palette set up in the main window (the functions the app calls, the key
// that toggles it) and the two islands that install them (island.tsx).
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { app, attentionSessions, openSessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { isMounted, unmountIsland } from '../../app/mount';
import { chatEventHub } from '../chat/chat-test-events';
import { CommandPaletteHooked, CommandsWindow, commandsMain, commandsWindowSession, currentCommandPalette, mainCommandPalette, setupCommandsMain } from './CommandPalette';
import { installCommandsIsland, installCommandsWindow } from './island';
import { partly, unchecked } from '../../../../testing/stand-in';
import { instance } from '../../../../testing/must';
import type { Terminal } from '@xterm/xterm';
import type { TerminalEntry } from '../../terminal/terminal-manager';

const entry = (name: string): CommandDoc => ({ id: `claude:slash:${name}`, cli: 'claude', kind: 'slash', command: `/${name}`, name, description: `About ${name}`, source: 'official-docs' });
const CATALOG: CommandCatalog = { cli: 'claude', target: 'agent', version: { session: '2.1.0' }, docs: { origin: 'bundled' }, entries: [entry('compact'), entry('exit')] };

const hub = chatEventHub();
let api: Record<string, unknown>;
const getCommandCatalog = vi.fn();
const getCommandCatalogClis = vi.fn<() => Promise<string[]>>();
const off = vi.fn();

const useAddress = (search: string) => window.history.replaceState({}, '', `/commands.html${search}`);

beforeEach(() => {
  hub.reset();
  getCommandCatalog.mockReset().mockResolvedValue(CATALOG);
  off.mockReset();
  getCommandCatalogClis.mockReset().mockResolvedValue(['claude', 'codex']);
  api = {
    getCommandCatalogClis,
    getCommandCatalog,
    onCliBusyState: hub.on('busy'),
    onTerminalNotification: hub.on('notice'),
    onCommandCatalogUpdated: (listener: (info: { cli?: string } | null) => void) => {
      hub.on('updated')((...args) => {
        Reflect.apply(listener, undefined, args);
      });
      return off;
    },
    sendInput: vi.fn(),
    writeClipboard: vi.fn().mockResolvedValue(undefined),
    getWindowOnTop: vi.fn().mockResolvedValue(false),
    setWindowOnTop: vi.fn().mockResolvedValue(false),
    pauseShortcuts: vi.fn().mockResolvedValue(undefined),
    onShortcutsChanged: vi.fn(),
    getShortcuts: vi.fn().mockResolvedValue({}),
  };
  Object.assign(window, { api: api });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  useAddress('');
  document.body.className = '';
  document.title = '';
  app.activeSessionId = null;
  openSessions.clear();
  sessionMap().clear();
  attentionSessions.clear();
  sessionBusyState.clear();
  Reflect.deleteProperty(window, 'api');
});

describe('commandsWindowSession', () => {
  test('reads the session, its CLI, type, title and shell CLI from the address', () => {
    expect(commandsWindowSession('?session=s1&runtime=codex&type=terminal&title=Fix%20it&cli=claude&folder=%2Fwork%2Fshop')).toEqual({ sessionId: 's1', runtime: 'codex', type: 'terminal', title: 'Fix it', cli: 'claude', folder: '/work/shop' });
    expect(commandsWindowSession('?session=s1')).toEqual({ sessionId: 's1', runtime: null, type: null, title: '', cli: null, folder: '' });
  });

  test('none without a session, or from a query that cannot be read', () => {
    expect(commandsWindowSession('')).toBeNull();
    expect(commandsWindowSession(unchecked<string>(Symbol('x')))).toBeNull();
  });
});

describe('CommandsWindow', () => {
  test('opens the palette of the session in the address and names the window after it', async () => {
    useAddress('?session=s1&runtime=claude&title=Fix%20it');
    render(<CommandsWindow />);
    expect(await screen.findByRole('dialog', { name: 'Commands' })).toHaveClass('cmdp--window');
    expect(document.title).toBe('Commands · Fix it');
    expect(document.body).toHaveClass('commands-window');
    expect(getCommandCatalog).toHaveBeenCalledWith('s1', { runtime: 'claude' });
    expect(document.querySelector('.cmdp-foot')?.textContent).toContain('Ctrl+↵');
  });

  test('a shell window opens on its CLI; a window with no title is just "Commands"; Darwin shows the Command key', async () => {
    (api as { platform?: string }).platform = 'darwin';
    useAddress('?session=t1&type=terminal&cli=codex');
    render(<CommandsWindow />);
    await screen.findByRole('dialog');
    expect(document.title).toBe('Commands');
    expect(getCommandCatalog).toHaveBeenCalledWith('t1', { cli: 'codex', runtime: 'terminal' });
    expect(must(document.querySelector('.cmdp-foot')).textContent).toContain('⌘↵');
  });

  test('with no session in the address it says so, and opens nothing', async () => {
    useAddress('');
    render(<CommandsWindow />);
    await waitFor(() => expect(document.body.textContent).toBe('No session to show commands for.'));
    expect(getCommandCatalog).not.toHaveBeenCalled();
    expect(document.title).toBe('');
  });

  test('a window with no session never finds one for the palette key', async () => {
    useAddress('');
    render(<CommandsWindow />);
    await waitFor(() => expect(document.body.textContent).toBe('No session to show commands for.'));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', shiftKey: true, ctrlKey: true, bubbles: true }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(getCommandCatalog).not.toHaveBeenCalled();
  });

  test('without the api the window has nothing to follow and nothing to open', async () => {
    Reflect.deleteProperty(window, 'api');
    useAddress('?session=s1&runtime=claude');
    render(<CommandsWindow />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('the session working or waiting changes what the details say; other sessions are ignored', async () => {
    useAddress('?session=s1&runtime=claude');
    render(<CommandsWindow />);
    await screen.findByRole('dialog');
    const runButton = () => must(document.querySelector<HTMLButtonElement>('[data-act="run"]'));
    expect(runButton()).not.toBeDisabled();
    hub.emit('busy', 'other', true);
    expect(runButton()).not.toBeDisabled();
    hub.emit('busy', 's1', true);
    expect(runButton()).toBeDisabled();
    expect(screen.getByText('Runs after the current turn.')).toBeInTheDocument();
    hub.emit('notice', 'other', 'm', 'attention');
    hub.emit('notice', 's1', 'm', 'attention');
    expect(screen.getByText(/waiting for your answer/)).toBeInTheDocument();
    hub.emit('notice', 's1', 'm', 'something else');
    expect(screen.getByText(/waiting for your answer/)).toBeInTheDocument();
    hub.emit('notice', 's1', '', 'answered');
    expect(screen.queryByText(/waiting for your answer/)).toBeNull();
    expect(screen.getByText('Runs after the current turn.')).toBeInTheDocument();
    hub.emit('notice', 's1', 'm', 'attention');
    hub.emit('busy', 's1', true);
    expect(screen.queryByText(/waiting for your answer/)).toBeNull();
    hub.emit('notice', 's1', '', 'idle');
    expect(runButton()).not.toBeDisabled();
    hub.emit('busy', 's1', false);
    expect(runButton()).not.toBeDisabled();
  });

  test('events before the catalog came leave the palette alone; newer docs are shown when they arrive', async () => {
    useAddress('?session=s1&runtime=claude');
    getCommandCatalog.mockReturnValueOnce(new Promise(() => {}));
    render(<CommandsWindow />);
    await screen.findByText('Loading commands…');
    hub.emit('busy', 's1', true);
    expect(screen.getByText('Loading commands…')).toBeInTheDocument();
  });

  test('newer docs of its CLI replace the list', async () => {
    useAddress('?session=s1&runtime=claude');
    render(<CommandsWindow />);
    await screen.findByRole('dialog');
    getCommandCatalog.mockResolvedValue({ ...CATALOG, entries: [entry('brand-new')] });
    hub.emit('updated', { cli: 'claude' });
    expect(await screen.findAllByText('/brand-new', { selector: '.cmdp-cmd' })).toHaveLength(2);
  });

  test('leaving the window takes the palette down and stops listening', async () => {
    useAddress('?session=s1&runtime=claude');
    const { unmount } = render(<CommandsWindow />);
    await screen.findByRole('dialog');
    unmount();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(off).toHaveBeenCalledOnce();
  });

  test('leaving before the palette opened opens nothing', async () => {
    useAddress('?session=s1&runtime=claude');
    let clis: (value: string[]) => void = () => {};
    getCommandCatalogClis.mockReturnValueOnce(
      new Promise((resolve) => {
        clis = resolve;
      }),
    );
    const { unmount } = render(<CommandsWindow />);
    unmount();
    clis(['claude']);
    await act(async () => {
      await Promise.resolve();
    });
    expect(getCommandCatalog).not.toHaveBeenCalled();
  });
});

describe('the palette of the main window', () => {
  let dispose: () => void = () => {};
  afterEach(() => {
    dispose();
  });

  const prepare = () => {
    sessionMap().set('s1', { sessionId: 's1', runtime: 'claude' });
    app.activeSessionId = 's1';
    const made = setupCommandsMain();
    dispose = made.dispose;
    return made.controller;
  };

  test('before it is set up there is nothing', () => {
    expect(mainCommandPalette()).toBeNull();
    expect(commandsMain()).toBeNull();
    expect(currentCommandPalette()).toBeUndefined();
  });

  test("its functions work on the app's own state: the session in front, busy, waiting", async () => {
    const controller = prepare();
    const fns = must(commandsMain());
    expect(mainCommandPalette()).toBe(controller);
    const header = document.createElement('div');
    header.id = 'terminal-header-controls';
    document.body.append(header);
    await fns.initCommandCatalog();
    expect(fns.sessionHasCommandCatalog(must(fns.commandCatalogTarget()).session)).toBe(true);
    fns.updateCommandCatalogButton();
    expect(must(document.getElementById('command-catalog-btn')).style.display).toBe('');
    attentionSessions.add('s1');
    expect(fns.commandCatalogState('s1')).toBe('attention');
    attentionSessions.clear();
    sessionBusyState.set('s1', true);
    expect(fns.commandCatalogState('s1')).toBe('busy');
    await fns.openCommandPalette();
    expect(currentCommandPalette()?.sessionId).toBe('s1');
    fns.closeCommandPalette();
    expect(currentCommandPalette()).toBeNull();
    fns.toggleCommandPalette();
    expect(currentCommandPalette()).not.toBeNull();
    const focus = vi.fn();
    openSessions.set('s1', partly<TerminalEntry>({ session: { sessionId: 's1' }, terminal: partly<Terminal>({ focus }) }));
    fns.focusCommandTerminal('s1');
    expect(focus).toHaveBeenCalledOnce();
    fns.closeCommandPalette();
    must(document.getElementById('command-catalog-btn')).click();
    expect(currentCommandPalette()).not.toBeNull();
    must(document.getElementById('command-catalog-btn')).click();
    expect(currentCommandPalette()).toBeNull();
    app.activeSessionId = null;
    expect(fns.commandCatalogTarget()).toBeNull();
  });

  test("newer docs reach the open palette through the app's subscription", async () => {
    const controller = prepare();
    await controller.loadClis();
    await controller.open();
    getCommandCatalog.mockResolvedValue({ ...CATALOG, entries: [entry('fresh')] });
    hub.emit('updated', { cli: 'claude' });
    await waitFor(() => expect(controller.palette?.catalog?.entries[0]?.name).toBe('fresh'));
  });

  test('taking it down stops the subscription and closes the palette; a newer setup is left alone', async () => {
    const first = prepare();
    await first.loadClis();
    await first.open();
    const second = setupCommandsMain();
    expect(mainCommandPalette()).toBe(second.controller);
    dispose();
    expect(off).toHaveBeenCalledOnce();
    expect(first.palette).toBeNull();
    expect(mainCommandPalette()).toBe(second.controller);
    dispose = second.dispose;
    dispose();
    expect(mainCommandPalette()).toBeNull();
    expect(commandsMain()).toBeNull();
    dispose = () => {};
  });

  test('an api without the subscription is set up and taken down all the same', () => {
    delete api.onCommandCatalogUpdated;
    prepare();
    dispose();
    expect(off).not.toHaveBeenCalled();
    dispose = () => {};
    Reflect.deleteProperty(window, 'api');
    dispose = setupCommandsMain().dispose;
  });

  test('Mod+Shift+K toggles the palette once, wherever the key is heard', async () => {
    const controller = prepare();
    await controller.loadClis();
    render(<CommandPaletteHooked controller={controller} />);
    const press = (init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { code: 'KeyK', shiftKey: true, ctrlKey: true, bubbles: true, cancelable: true, ...init });
      document.dispatchEvent(event);
      return event;
    };
    await act(async () => {
      press();
      await Promise.resolve();
    });
    expect(controller.palette).not.toBeNull();
    const handled = new KeyboardEvent('keydown', { code: 'KeyK', shiftKey: true, ctrlKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(handled, '_commandPaletteHandled', { value: true });
    document.dispatchEvent(handled);
    expect(controller.palette).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', shiftKey: true, ctrlKey: true, bubbles: true }));
    expect(controller.palette).not.toBeNull();
    await act(async () => {
      press();
      await Promise.resolve();
    });
    expect(controller.palette).toBeNull();
  });
});

describe('the islands', () => {
  test("the main window's island sets the palette up and mounts it in a container of its own", () => {
    const before = document.body.children.length;
    installCommandsIsland();
    try {
      expect(commandsMain()).not.toBeNull();
      const container = instance(must(document.body.children[before]), HTMLElement);
      expect(container.hidden).toBe(true);
      expect(isMounted(container)).toBe(true);
      unmountIsland(container, { sync: true });
    } finally {
      mainCommandPalette()?.close();
    }
  });

  test("the commands window's island mounts the window", async () => {
    useAddress('?session=s1&runtime=claude');
    const before = document.body.children.length;
    installCommandsWindow();
    // The user's shortcuts are asked for, so the palette's own key is the one they chose.
    expect(api.pauseShortcuts).toHaveBeenCalledWith(false);
    expect(api.getShortcuts).toHaveBeenCalledOnce();
    const container = instance(must(document.body.children[before]), HTMLElement);
    expect(container.hidden).toBe(true);
    expect(isMounted(container)).toBe(true);
    await screen.findByRole('dialog', { name: 'Commands' });
    unmountIsland(container, { sync: true });
  });
});
