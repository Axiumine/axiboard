// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette's controller (controller.ts), first part: the button in the terminal header, the session in
// front, opening and closing the palette, a click outside, where it sits, and the pin.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { CommandPaletteController } from './controller';
import type { PaletteHost, Session, TerminalEntry } from './controller';
import { rectWith } from '../../../../testing/git-graph/kit';

const entry = (over: Partial<CommandDoc> & { name: string }): CommandDoc => ({
  id: `claude:slash:${over.name}`, cli: 'claude', kind: 'slash', command: `/${over.name}`, description: over.name, source: 'official-docs', ...over,
});
const CATALOG: CommandCatalog = {
  cli: 'claude', target: 'agent', version: {}, docs: { origin: 'bundled' },
  entries: [entry({ name: 'compact' }), entry({ name: 'exit' })],
};

type Api = {
  getCommandCatalogClis: ReturnType<typeof vi.fn>;
  getCommandCatalog: ReturnType<typeof vi.fn>;
  openCommandsWindow: ReturnType<typeof vi.fn>;
};
let api: Api & { platform: string };
let state: { active: string | null; open: Map<string, TerminalEntry>; sessions: Map<string, Session>; mac: boolean; inWindow: boolean };

const host = (): PaletteHost => ({
  inWindow: state.inWindow,
  isMac: () => state.mac,
  activeSessionId: () => state.active,
  openSessions: () => state.open,
  sessionMap: () => state.sessions,
  attention: () => new Set(),
  busy: () => new Map(),
});
const make = () => new CommandPaletteController(host());
/** The platform of the host and of the page's shortcuts (window.api.platform) change together. */
const setMac = (mac: boolean): void => { state.mac = mac; api.platform = mac ? 'darwin' : 'linux'; };
/** A controller whose session in front is a Claude one, with the CLIs known. */
async function ready() {
  const controller = make();
  await controller.loadClis();
  return controller;
}

beforeEach(() => {
  state = { active: 's1', open: new Map(), sessions: new Map([['s1', { sessionId: 's1', runtime: 'claude' }]]), mac: false, inWindow: false };
  api = {
    getCommandCatalogClis: vi.fn().mockResolvedValue(['claude', 'codex']),
    getCommandCatalog: vi.fn().mockResolvedValue(CATALOG),
    openCommandsWindow: vi.fn(),
    platform: 'linux',
  };
  Object.assign(window, { api: api });
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'api');
});

describe('target, hasCatalog, state', () => {
  test('the session in front comes from the open terminal, else from the session map; none when unknown', () => {
    const controller = make();
    state.open.set('s1', { session: { sessionId: 'real-id', runtime: 'codex' } });
    expect(controller.target()).toMatchObject({ sessionId: 'real-id', session: { runtime: 'codex' } });
    state.open.clear();
    expect(controller.target()).toMatchObject({ sessionId: 's1', entry: null });
    state.sessions.clear();
    expect(controller.target()).toBeNull();
    state.active = null;
    expect(controller.target()).toBeNull();
  });

  test('a session has a catalog when its CLI is known; a shell when any CLI is', async () => {
    const controller = make();
    expect(controller.hasCatalog(null)).toBe(false);
    expect(controller.hasCatalog({ type: 'terminal' })).toBe(false);
    await controller.loadClis();
    expect(controller.hasCatalog({ type: 'terminal' })).toBe(true);
    expect(controller.hasCatalog({})).toBe(true);
    expect(controller.hasCatalog({ runtime: 'opencode' })).toBe(false);
  });

  test('the CLIs the main process knows; a failure or no answer means none', async () => {
    const controller = make();
    api.getCommandCatalogClis.mockResolvedValueOnce(null);
    await controller.loadClis();
    expect(controller.clis).toEqual([]);
    await controller.loadClis();
    expect(controller.clis).toEqual(['claude', 'codex']);
    api.getCommandCatalogClis.mockRejectedValueOnce(new Error('down'));
    await controller.loadClis();
    expect(controller.clis).toEqual([]);
  });

  test('state: waiting for an answer, working, or idle', () => {
    const attention = new Set(['a']);
    const busy = new Map([['b', true], ['c', false]]);
    const controller = new CommandPaletteController({ ...host(), attention: () => attention, busy: () => busy });
    expect([controller.state('a'), controller.state('b'), controller.state('c'), controller.state('d')]).toEqual(['attention', 'busy', 'idle', 'idle']);
  });

  test('subscribers hear every new snapshot until they leave', async () => {
    const controller = await ready();
    const listener = vi.fn();
    const leave = controller.subscribe(listener);
    await controller.open();
    expect(listener).toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({ palette: { sessionId: 's1' }, clis: ['claude', 'codex'] });
    listener.mockClear();
    leave();
    controller.close();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('the button in the terminal header', () => {
  const header = (...ids: string[]) => {
    const controls = document.createElement('div');
    controls.id = 'terminal-header-controls';
    for (const id of ids) { const el = document.createElement('span'); el.id = id; controls.append(el); }
    document.body.append(controls);
    return controls;
  };

  test('is made once, before the project files button, titled with the shortcut of the platform', async () => {
    const controls = header('first', 'project-files-btn');
    const controller = make();
    const click = vi.fn();
    await controller.initButton(click);
    const button = must(document.getElementById('command-catalog-btn'));
    expect(button.title).toBe('Commands (Ctrl+Shift+K)');
    expect(button.nextElementSibling?.id).toBe('project-files-btn');
    expect(controls.children).toHaveLength(3);
    button.click();
    expect(click).toHaveBeenCalledOnce();
    await controller.initButton(click);
    expect(controls.children).toHaveLength(3);
    expect(button.style.display).toBe('');
  });

  test('on a Mac the title says ⇧⌘K; the button goes before the stop button, or last', async () => {
    setMac(true);
    header('terminal-stop-btn');
    const controller = make();
    await controller.initButton(() => {});
    expect(must(document.getElementById('command-catalog-btn')).title).toBe('Commands (⇧⌘K)');
    expect(must(document.getElementById('command-catalog-btn')).nextElementSibling?.id).toBe('terminal-stop-btn');
    document.body.replaceChildren();
    header('other');
    const second = make();
    await second.initButton(() => {});
    expect(document.getElementById('terminal-header-controls')?.lastElementChild?.id).toBe('command-catalog-btn');
  });

  test('without the header there is no button, and the button follows the session in front', async () => {
    const controller = make();
    await controller.initButton(() => {});
    expect(controller.button).toBeNull();
    controller.updateButton();
    header();
    await controller.initButton(() => {});
    const button = must(controller.button);
    expect(button.style.display).toBe('');
    state.sessions.set('s1', { sessionId: 's1', runtime: 'opencode' });
    controller.updateButton();
    expect(button.style.display).toBe('none');
  });

  test('a palette on another session closes when the session in front changes, or follows when pinned', async () => {
    header();
    const controller = make();
    await controller.initButton(() => {});
    await controller.open();
    expect(must(controller.button).getAttribute('aria-expanded')).toBe('true');
    controller.updateButton();
    expect(controller.palette?.sessionId).toBe('s1');
    state.sessions.set('s2', { sessionId: 's2', runtime: 'claude' });
    state.active = 's2';
    controller.updateButton();
    expect(controller.palette).toBeNull();
    expect(must(controller.button).getAttribute('aria-expanded')).toBe('false');
    localStorage.setItem('commandPalette.pinned', '1');
    state.active = 's1';
    await controller.open();
    state.active = 's2';
    controller.updateButton();
    await vi.waitFor(() => expect(controller.palette?.sessionId).toBe('s2'));
    state.sessions.set('s3', { sessionId: 's3', runtime: 'opencode' });
    state.active = 's3';
    controller.updateButton();
    expect(controller.palette).toBeNull();
  });
});

describe('open, close, toggle', () => {
  test('toggle opens, then closes; in a window of its own it does nothing', async () => {
    const controller = await ready();
    controller.toggle();
    expect(controller.palette).not.toBeNull();
    controller.toggle();
    expect(controller.palette).toBeNull();
    state.inWindow = true;
    const inWindow = make();
    inWindow.toggle();
    expect(inWindow.palette).toBeNull();
  });

  test('opens on the first tab of the catalog, and reads it for the CLI of the session', async () => {
    const controller = await ready();
    const anchor = document.createElement('button');
    await controller.open({ anchor });
    expect(api.getCommandCatalog).toHaveBeenCalledWith('s1', { runtime: 'claude' });
    expect(controller.palette).toMatchObject({ tab: 'commands', empty: null, cli: 'claude', anchor, window: false, pinned: false });
    expect(controller.getSnapshot().focus).toBe('search');
  });

  test('nothing opens without a session or a catalog for it; close without a palette is quiet', async () => {
    const controller = make();
    await controller.open();
    expect(controller.palette).toBeNull();
    await controller.loadClis();
    state.active = null;
    await controller.open();
    expect(controller.palette).toBeNull();
    controller.close();
    expect(api.getCommandCatalog).not.toHaveBeenCalled();
  });

  test('a shell starts on the first CLI, or on the one asked for; its catalog is asked as a terminal one', async () => {
    state.sessions.set('s1', { sessionId: 's1', type: 'terminal' });
    const controller = await ready();
    await controller.open();
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { cli: 'claude', runtime: 'terminal' });
    await controller.open({ cli: 'codex' });
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { cli: 'codex', runtime: 'terminal' });
  });

  test('a session that names neither its id nor its CLI is the one in front, and a Claude one', async () => {
    state.open.set('s1', { session: {} });
    const controller = await ready();
    await controller.open();
    expect(controller.palette?.sessionId).toBe('s1');
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { runtime: 'claude' });
  });

  test('a session of another CLI asks for its own', async () => {
    state.sessions.set('s1', { sessionId: 's1', runtime: 'codex' });
    const controller = await ready();
    await controller.open();
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { runtime: 'codex' });
  });

  test('a catalog that cannot be read shows "none"; a catalog with no entries has no tab', async () => {
    const controller = await ready();
    api.getCommandCatalog.mockResolvedValueOnce(null);
    await controller.open();
    expect(controller.palette).toMatchObject({ empty: 'none', catalog: null });
    api.getCommandCatalog.mockRejectedValueOnce(new Error('boom'));
    await controller.open();
    expect(controller.palette?.empty).toBe('none');
    api.getCommandCatalog.mockResolvedValueOnce({ ...CATALOG, entries: [] });
    await controller.open();
    expect(controller.palette).toMatchObject({ tab: null, empty: null });
  });

  test('an answer for a palette that was closed or replaced meanwhile is dropped', async () => {
    const controller = await ready();
    let late: (catalog: CommandCatalog) => void = () => {};
    api.getCommandCatalog.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
    const first = controller.open();
    controller.close();
    late(CATALOG);
    await first;
    expect(controller.palette).toBeNull();
  });

  test('the pin that was saved is read when the palette opens; a broken storage reads as not pinned', async () => {
    localStorage.setItem('commandPalette.pinned', '1');
    const controller = await ready();
    await controller.open();
    expect(controller.palette?.pinned).toBe(true);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); } });
    await controller.open();
    expect(controller.palette?.pinned).toBe(false);
    vi.stubGlobal('localStorage', undefined);
    await controller.open();
    expect(controller.palette?.pinned).toBe(false);
  });

  test('in a window of its own the palette is never pinned and sits in the window', async () => {
    state.inWindow = true;
    localStorage.setItem('commandPalette.pinned', '1');
    const controller = await ready();
    await controller.open();
    expect(controller.palette).toMatchObject({ pinned: false, window: true });
  });
});

describe('outside clicks and placement', () => {
  const outsideEvent = (target: Node) => ({ target });

  test('a click outside closes, unless inside the palette or its button, pinned, or in a window', async () => {
    const controller = await ready();
    const anchor = document.createElement('button');
    const inner = document.createElement('i');
    anchor.append(inner);
    const el = document.createElement('div');
    const child = document.createElement('b');
    el.append(child);
    document.body.append(anchor, el);
    controller.outside(outsideEvent(document.body));
    await controller.open({ anchor });
    controller.el = el;
    controller.outside(outsideEvent(child));
    controller.outside(outsideEvent(inner));
    expect(controller.palette).not.toBeNull();
    must(controller.palette).pinned = true;
    controller.outside(outsideEvent(document.body));
    expect(controller.palette).not.toBeNull();
    must(controller.palette).pinned = false;
    must(controller.palette).window = true;
    controller.outside(outsideEvent(document.body));
    expect(controller.palette).not.toBeNull();
    must(controller.palette).window = false;
    controller.outside(outsideEvent(document.body));
    expect(controller.palette).toBeNull();
  });

  test('the real mouse and resize events reach the open palette', async () => {
    const controller = await ready();
    await controller.open();
    const el = document.createElement('div');
    controller.el = el;
    window.dispatchEvent(new Event('resize'));
    expect(el.style.width).not.toBe('');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(controller.palette).toBeNull();
  });

  test('place: under the anchor when it is drawn, else near the top right of the window', async () => {
    const controller = await ready();
    controller.place();
    const anchor = document.createElement('button');
    await controller.open({ anchor });
    controller.place();
    const el = document.createElement('div');
    controller.el = el;
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    controller.place();
    expect(el.style).toMatchObject({ width: '720px', left: '272px', top: '48px' });
    Object.defineProperty(anchor, 'offsetParent', { value: document.body });
    anchor.getBoundingClientRect = () => rectWith({ right: 600, bottom: 100 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    controller.place();
    expect(el.style).toMatchObject({ width: '720px', left: '8px', top: '106px' });
    vi.stubGlobal('innerWidth', 400);
    controller.place();
    expect(el.style.width).toBe('384px');
    must(controller.palette).window = true;
    el.style.width = '';
    controller.place();
    expect(el.style.width).toBe('');
  });

  test('place uses the button of the header when the palette has no anchor', async () => {
    const controls = document.createElement('div');
    controls.id = 'terminal-header-controls';
    document.body.append(controls);
    const controller = await ready();
    await controller.initButton(() => {});
    await controller.open();
    const el = document.createElement('div');
    controller.el = el;
    const button = must(controller.button);
    Object.defineProperty(button, 'offsetParent', { value: document.body });
    button.getBoundingClientRect = () => rectWith({ right: 700, bottom: 20 });
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    controller.place();
    expect(el.style.top).toBe('26px');
  });
});

describe('the pin and the tools', () => {
  test('pinning keeps the choice in the storage, unpinning takes it away; a missing storage is no error', async () => {
    const controller = await ready();
    controller.togglePin();
    await controller.open();
    controller.togglePin();
    expect(localStorage.getItem('commandPalette.pinned')).toBe('1');
    controller.togglePin();
    expect(localStorage.getItem('commandPalette.pinned')).toBeNull();
    vi.stubGlobal('localStorage', undefined);
    controller.togglePin();
    expect(controller.palette?.pinned).toBe(true);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem: () => {} });
    controller.togglePin();
    controller.togglePin();
    expect(controller.palette?.pinned).toBe(true);
  });

  test('closing the tool closes the palette and gives the terminal the focus; in a window, closes the window', async () => {
    const focus = vi.fn();
    state.open.set('s1', { session: { sessionId: 's1', runtime: 'claude' }, terminal: { focus } });
    const controller = await ready();
    controller.closeTool();
    await controller.open();
    controller.closeTool();
    expect(controller.palette).toBeNull();
    expect(focus).toHaveBeenCalledOnce();
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    await controller.open();
    must(controller.palette).window = true;
    controller.closeTool();
    expect(close).toHaveBeenCalledOnce();
    expect(controller.palette).not.toBeNull();
  });

  test('the terminal of another session in front, or none, is the one that gets the focus', () => {
    const focus = vi.fn();
    state.open.set('s2', { terminal: { focus } });
    state.open.set('s3', {});
    state.active = 's2';
    const controller = make();
    controller.focusTerminal('gone');
    expect(focus).toHaveBeenCalledOnce();
    controller.focusTerminal('s3');
    expect(focus).toHaveBeenCalledOnce();
    state.active = null;
    controller.focusTerminal('gone');
    expect(focus).toHaveBeenCalledOnce();
  });

  test('the palette opens in a window of its own with the session and a clean title, then closes in the page', async () => {
    state.sessions.set('s1', { sessionId: 's1', runtime: 'claude', name: '<b>Fix</b> the bug' });
    const controller = make();
    controller.openInWindow();
    await controller.loadClis();
    await controller.open();
    controller.openInWindow();
    expect(api.openCommandsWindow).toHaveBeenCalledWith({ sessionId: 's1', runtime: 'claude', type: null, title: 'Fix the bug', cli: null });
    expect(controller.palette).toBeNull();
  });

  test('a shell\'s palette names its CLI; a session no longer in front is read from the map; an unnamed one has no title', async () => {
    state.sessions.set('s1', { sessionId: 's1', type: 'terminal', aiTitle: 'AI title' });
    state.sessions.set('s2', { sessionId: 's2', runtime: 'claude' });
    api.getCommandCatalog.mockResolvedValue({ ...CATALOG, target: 'terminal', cli: 'codex' });
    const controller = await ready();
    await controller.open();
    controller.openInWindow();
    expect(api.openCommandsWindow).toHaveBeenLastCalledWith({ sessionId: 's1', runtime: null, type: 'terminal', title: 'AI title', cli: 'codex' });
    await controller.open();
    state.active = 's2';
    controller.openInWindow();
    expect(api.openCommandsWindow).toHaveBeenLastCalledWith({ sessionId: 's1', runtime: null, type: 'terminal', title: 'AI title', cli: 'codex' });
    state.sessions.set('s3', { sessionId: 's3', runtime: 'claude' });
    state.active = 's3';
    await controller.open();
    state.sessions.delete('s3');
    state.active = null;
    controller.openInWindow();
    expect(api.openCommandsWindow).toHaveBeenLastCalledWith({ sessionId: 's3', runtime: null, type: null, title: '', cli: 'codex' });
  });

  test('the palette key is Mod+Shift+K: Ctrl on Windows and Linux, Cmd on a Mac', () => {
    const controller = make();
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { code: 'KeyK', shiftKey: true, ...init });
    expect(controller.isPaletteKey(key({ ctrlKey: true }))).toBe(true);
    expect(controller.isPaletteKey(key({ ctrlKey: true, metaKey: true }))).toBe(false);
    expect(controller.isPaletteKey(key({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(controller.isPaletteKey(key({ metaKey: true }))).toBe(false);
    setMac(true);
    expect(controller.isPaletteKey(key({ metaKey: true }))).toBe(true);
    expect(controller.isPaletteKey(key({ metaKey: true, ctrlKey: true }))).toBe(false);
    expect(controller.isPaletteKey(key({ ctrlKey: true }))).toBe(false);
    expect(controller.isPaletteKey(new KeyboardEvent('keydown', { code: 'KeyK', metaKey: true }))).toBe(false);
  });
});
