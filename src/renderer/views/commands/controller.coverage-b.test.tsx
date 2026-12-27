// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette's controller (controller.ts), second part: what its controls and keys do, and what a pick
// does with a command (insert it, run it after a question, copy it, open its docs), and newer docs arriving.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { CatalogSessionState, CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { CommandPaletteController } from './controller';
import type { PaletteHost, Session, TerminalEntry } from './controller';
import { callsOf } from '../../../../testing/must';

const entry = (over: Partial<CommandDoc> & { name: string }): CommandDoc => ({
  id: `claude:slash:${over.name}`,
  cli: 'claude',
  kind: 'slash',
  command: `/${over.name}`,
  description: over.name,
  source: 'official-docs',
  ...over,
});
const COMPACT = entry({ name: 'compact', docUrl: 'https://example.com/compact' });
const EXIT = entry({ name: 'exit', flags: ['endsSession'] });
const ADD_DIR = entry({ name: 'add-dir', argsRequired: true, inputArgs: '<path>' });
const MODEL = entry({ id: 'claude:flag:model', name: '--model', kind: 'flag', command: '--model', example: 'claude --model opus' });
const SHORTCUT = entry({ id: 'claude:shortcut:ctrl-r', name: 'Ctrl+R', kind: 'shortcut', command: 'Ctrl+R' });
const CATALOG: CommandCatalog = {
  cli: 'claude',
  target: 'agent',
  version: {},
  docs: { origin: 'bundled' },
  entries: [COMPACT, EXIT, ADD_DIR, MODEL, SHORTCUT],
};

let api: Record<'getCommandCatalogClis' | 'getCommandCatalog' | 'sendInput' | 'writeClipboard' | 'openExternal' | 'getInstallers' | 'onInstallersChanged', ReturnType<typeof vi.fn>>;
let sessionState: CatalogSessionState;
let inWindow: boolean;
let mac = false;
let focus: Mock<() => void>;

const host = (): PaletteHost => ({
  inWindow,
  isMac: () => mac,
  activeSessionId: () => 's1',
  openSessions: () => new Map<string, TerminalEntry>([['s1', { session: { sessionId: 's1', runtime: 'claude' }, terminal: { focus } }]]),
  sessionMap: () => new Map<string, Session>([['s1', { sessionId: 's1', runtime: 'claude' }]]),
  attention: () => new Set(sessionState === 'attention' ? ['s1'] : []),
  busy: () => new Map([['s1', sessionState === 'busy']]),
});
async function opened(catalog: CommandCatalog = CATALOG) {
  api.getCommandCatalog.mockResolvedValue(catalog);
  const controller = new CommandPaletteController(host());
  await controller.loadClis();
  await controller.open();
  return controller;
}
const key = (name: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: name, cancelable: true, ...init });
const sent = () => callsOf(api.sendInput);

beforeEach(() => {
  api = {
    getCommandCatalogClis: vi.fn().mockResolvedValue(['claude']),
    getCommandCatalog: vi.fn(),
    sendInput: vi.fn(),
    writeClipboard: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn(),
    getInstallers: vi.fn().mockResolvedValue({ installers: [], runs: {}, settings: {} }),
    onInstallersChanged: vi.fn(() => () => {}),
  };
  Object.assign(window, { api: api });
  sessionState = 'idle';
  inWindow = false;
  mac = false;
  focus = vi.fn<() => void>();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'api');
});

describe('the controls', () => {
  test('typing searches across the tabs and goes back to the first entry; a tab shows its own entries', async () => {
    const controller = await opened();
    controller.clickRow(1);
    expect(controller.palette?.selected).toBe(1);
    controller.setQuery('exit');
    expect(controller.palette).toMatchObject({ query: 'exit', selected: 0, confirm: null });
    expect(controller.entries().map((e) => e.name)).toEqual(['exit']);
    controller.setQuery('');
    controller.pickTab('cli');
    expect(controller.entries().map((e) => e.name)).toEqual(['--model']);
    expect(controller.getSnapshot().focus).toBe('search');
  });

  test('nothing happens to a closed palette, one still loading, or a CLI already shown', async () => {
    const controller = new CommandPaletteController(host());
    await controller.loadClis();
    controller.setQuery('x');
    controller.pickTab('cli');
    controller.pickCli('codex');
    controller.clickRow(1);
    controller.select(1);
    controller.togglePin();
    controller.closeTool();
    controller.openInWindow();
    controller.key(key('Escape'));
    await controller.act('primary');
    await controller.catalogUpdated(null);
    controller.render();
    expect(controller.entries()).toEqual([]);
    api.getCommandCatalog.mockReturnValue(new Promise(() => {}));
    void controller.open();
    controller.pickCli('codex');
    controller.render();
    await controller.act('primary');
    await controller.catalogUpdated(null);
    expect(api.getCommandCatalog).toHaveBeenCalledTimes(1);
    expect(controller.palette?.empty).toBe('loading');
  });

  test('another CLI opens its catalog in place, keeping the anchor; the same one does not', async () => {
    const anchor = document.createElement('button');
    api.getCommandCatalog.mockResolvedValue(CATALOG);
    const controller = new CommandPaletteController(host());
    await controller.loadClis();
    await controller.open({ anchor });
    controller.pickCli('claude');
    expect(api.getCommandCatalog).toHaveBeenCalledTimes(1);
    controller.pickCli('codex');
    await vi.waitFor(() => expect(api.getCommandCatalog).toHaveBeenCalledTimes(2));
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { cli: 'codex', runtime: 'claude' });
    expect(controller.palette?.anchor).toBe(anchor);
  });

  test('a second click on the selected row acts on it; a click on another row only selects it', async () => {
    const controller = await opened();
    controller.clickRow(0);
    await vi.waitFor(() => expect(sent()).toEqual([['s1', '/compact ']]));
    const second = await opened();
    second.clickRow(2);
    expect(second.palette?.selected).toBe(2);
    expect(second.getSnapshot().focus).toBe('search');
  });

  test('the selection stays inside the entries a search leaves', async () => {
    const controller = await opened();
    controller.clickRow(4);
    controller.setQuery('exit');
    controller.render();
    expect(controller.palette?.selected).toBe(0);
    controller.setQuery('nothing matches this');
    expect(controller.palette?.selected).toBe(0);
  });
});

describe('keys', () => {
  test('arrows go round the entries, and do nothing when the search finds none', async () => {
    const controller = await opened();
    const down = key('ArrowDown');
    controller.key(down);
    expect(down.defaultPrevented).toBe(true);
    expect(controller.palette?.selected).toBe(1);
    controller.key(key('ArrowUp'));
    controller.key(key('ArrowUp'));
    expect(controller.palette?.selected).toBe(2);
    controller.setQuery('nothing matches this');
    controller.key(key('ArrowDown'));
    expect(controller.palette?.selected).toBe(0);
  });

  test('on a Mac the Command key runs, and Control does not', async () => {
    vi.useFakeTimers();
    mac = true;
    const controller = await opened();
    controller.key(key('Enter', { ctrlKey: true }));
    await vi.advanceTimersByTimeAsync(80);
    expect(sent()).toEqual([['s1', '/compact ']]);
    const second = await opened();
    second.key(key('Enter', { metaKey: true }));
    await vi.advanceTimersByTimeAsync(80);
    expect(sent()).toEqual([
      ['s1', '/compact '],
      ['s1', '/compact '],
      ['s1', '\r'],
    ]);
  });

  test('Escape drops a question first, then closes the palette and gives the terminal the focus', async () => {
    const controller = await opened();
    controller.clickRow(1);
    await controller.act('run');
    expect(controller.palette?.confirm).not.toBeNull();
    controller.key(key('Escape'));
    expect(controller.palette?.confirm).toBeNull();
    controller.key(key('Escape'));
    expect(controller.palette).toBeNull();
    expect(focus).toHaveBeenCalledOnce();
  });

  test('in a window of its own Escape clears the search and never closes', async () => {
    inWindow = true;
    const controller = await opened();
    controller.setQuery('exit');
    controller.key(key('Escape'));
    expect(controller.palette).toMatchObject({ query: '', selected: 0 });
    controller.key(key('Escape'));
    expect(controller.palette).not.toBeNull();
  });

  test('Enter does the main thing, Ctrl+Enter runs, and Enter answers a question', async () => {
    vi.useFakeTimers();
    const controller = await opened();
    controller.key(key('Enter'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent()).toEqual([['s1', '/compact ']]);
    const second = await opened();
    second.clickRow(1);
    second.key(key('Enter', { ctrlKey: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(second.palette?.confirm).toMatchObject({ id: EXIT.id, action: 'run' });
    second.key(key('Enter'));
    await vi.advanceTimersByTimeAsync(80);
    expect(sent()).toEqual([
      ['s1', '/compact '],
      ['s1', '/exit '],
      ['s1', '\r'],
    ]);
    expect(second.palette).toBeNull();
  });

  test('Tab goes to the next tab and Shift+Tab to the previous, with no search; a search keeps Tab', async () => {
    const controller = await opened();
    controller.key(key('Tab'));
    expect(controller.palette?.tab).toBe('cli');
    controller.key(key('Tab'));
    expect(controller.palette?.tab).toBe('shortcuts');
    controller.key(key('Tab'));
    expect(controller.palette?.tab).toBe('installers');
    controller.key(key('Tab'));
    expect(controller.palette?.tab).toBe('commands');
    controller.key(key('Tab', { shiftKey: true }));
    expect(controller.palette?.tab).toBe('installers');
    controller.pickTab('shortcuts');
    controller.setQuery('exit');
    const tab = key('Tab');
    controller.key(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(controller.palette?.tab).toBe('shortcuts');
  });

  test("Tab in a catalog without entries has only the Installers tab to go to; other keys are not the palette's", async () => {
    const controller = await opened({ ...CATALOG, entries: [] });
    expect(controller.palette?.tab).toBeNull();
    controller.key(key('Tab'));
    expect(controller.palette?.tab).toBe('installers');
    controller.key(key('a'));
    expect(controller.palette).not.toBeNull();
  });
});

describe('a pick', () => {
  test('insert: the command is typed into the session, the palette closes, the terminal gets the focus', async () => {
    const controller = await opened();
    await controller.act('primary');
    expect(sent()).toEqual([['s1', '/compact ']]);
    expect(controller.palette).toBeNull();
    expect(focus).toHaveBeenCalledOnce();
  });

  test('nothing for no palette entry, a command that cannot be typed, or an unknown action', async () => {
    const controller = await opened();
    controller.setQuery('nothing matches this');
    await controller.act('primary');
    controller.setQuery('');
    controller.pickTab('shortcuts');
    await controller.act('primary');
    await controller.act('insert');
    await controller.act('copy');
    await controller.act('confirm');
    await controller.act('bogus');
    expect(sent()).toEqual([]);
    expect(api.writeClipboard).not.toHaveBeenCalled();
  });

  test('run: waits for a question when the command is risky, then types it and presses Enter 80 ms later', async () => {
    vi.useFakeTimers();
    const controller = await opened();
    controller.clickRow(1);
    await controller.act('run');
    expect(controller.palette?.confirm).toEqual({ id: EXIT.id, action: 'run', question: 'Run /exit? It ends the session in this terminal.' });
    expect(sent()).toEqual([]);
    await controller.act('confirm');
    expect(sent()).toEqual([['s1', '/exit ']]);
    await vi.advanceTimersByTimeAsync(80);
    expect(sent()).toEqual([
      ['s1', '/exit '],
      ['s1', '\r'],
    ]);
  });

  test('run: a command with nothing to ask runs at once; one that needs an argument or a CLI at work does not run', async () => {
    vi.useFakeTimers();
    const controller = await opened();
    await controller.act('run');
    await vi.advanceTimersByTimeAsync(80);
    expect(sent()).toEqual([
      ['s1', '/compact '],
      ['s1', '\r'],
    ]);
    const needsArgument = await opened();
    needsArgument.clickRow(2);
    await needsArgument.act('run');
    expect(needsArgument.palette?.confirm).toBeNull();
    sessionState = 'busy';
    const busy = await opened();
    await busy.act('run');
    expect(busy.palette).not.toBeNull();
    expect(sent()).toHaveLength(2);
  });

  test('a question answered for another command, or no question at all, is not an answer', async () => {
    const controller = await opened();
    await controller.act('confirm');
    controller.clickRow(1);
    await controller.act('run');
    controller.clickRow(0);
    await controller.act('confirm');
    expect(sent()).toEqual([]);
    controller.clickRow(1);
    await controller.act('cancel');
    expect(controller.palette?.confirm).toBeNull();
  });

  test('insert while the CLI waits for an answer asks first, and then goes to its question', async () => {
    sessionState = 'attention';
    const controller = await opened();
    await controller.act('primary');
    expect(controller.palette?.confirm).toEqual({ id: COMPACT.id, action: 'insert', question: 'The CLI is waiting for your answer: what you insert goes to its question.' });
    await controller.act('confirm');
    expect(sent()).toEqual([['s1', '/compact ']]);
  });

  test('pinned or in a window the palette stays open after a pick, with the question gone', async () => {
    localStorage.setItem('commandPalette.pinned', '1');
    const pinned = await opened();
    await pinned.act('primary');
    expect(pinned.palette).not.toBeNull();
    expect(pinned.getSnapshot().focus).toBe('drop');
    localStorage.clear();
    inWindow = true;
    const windowed = await opened();
    await windowed.act('primary');
    expect(windowed.palette).not.toBeNull();
    expect(sent()).toHaveLength(2);
  });

  test('copy: the text goes to the clipboard, the Copy button flashes in the page and not in the commands window', async () => {
    vi.useFakeTimers();
    const controller = await opened();
    controller.pickTab('cli');
    const el = document.createElement('div');
    const button = document.createElement('button');
    button.dataset.act = 'copy';
    button.textContent = 'Copy';
    el.append(button);
    controller.el = el;
    await controller.act('primary');
    expect(api.writeClipboard).toHaveBeenLastCalledWith('claude --model opus');
    expect(button.textContent).toBe('Copied');
    await vi.advanceTimersByTimeAsync(1300);
    expect(button.textContent).toBe('Copy');
    controller.el = null;
    await controller.act('copy');
    expect(api.writeClipboard).toHaveBeenCalledTimes(2);
    inWindow = true;
    const windowed = await opened();
    windowed.pickTab('cli');
    windowed.el = el;
    await windowed.act('primary');
    expect(button.textContent).toBe('Copy');
    expect(sent()).toEqual([]);
  });

  test('copy of a command that is typed at the prompt gives its text; Run of a command that can only be copied does nothing', async () => {
    const controller = await opened();
    await controller.act('copy');
    expect(api.writeClipboard).toHaveBeenCalledWith('/compact');
    controller.pickTab('cli');
    await controller.act('run');
    expect(sent()).toEqual([]);
  });

  test('the docs open in the browser when the entry has them', async () => {
    const controller = await opened();
    await controller.act('docs');
    expect(api.openExternal).toHaveBeenCalledWith('https://example.com/compact');
    controller.clickRow(1);
    await controller.act('docs');
    expect(api.openExternal).toHaveBeenCalledTimes(1);
  });

  test('the text goes to the session in front now, or to the one the palette was opened on when it is gone', async () => {
    const controller = await opened();
    const spy = vi.spyOn(controller, 'target').mockReturnValue(null);
    await controller.act('primary');
    expect(sent()).toEqual([['s1', '/compact ']]);
    spy.mockReturnValue({ sessionId: 'other', session: {}, entry: null });
    const second = await opened();
    vi.spyOn(second, 'target').mockReturnValue({ sessionId: 'other', session: {}, entry: null });
    await second.act('primary');
    expect(must(sent()[1])[0]).toBe('other');
  });
});

describe('newer docs', () => {
  const NEWER: CommandCatalog = { ...CATALOG, entries: [entry({ name: 'first' }), EXIT, COMPACT] };

  test('the open palette shows them and keeps the command that was selected', async () => {
    const controller = await opened();
    controller.clickRow(1);
    api.getCommandCatalog.mockResolvedValue(NEWER);
    await controller.catalogUpdated({ cli: 'claude' });
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { runtime: 'claude' });
    expect(controller.palette?.catalog).toBe(NEWER);
    expect(controller.palette?.selected).toBe(1);
    expect(controller.getSnapshot().focus).toBe('drop');
  });

  test('the selection goes to the first entry when its command is gone; no CLI named means this one', async () => {
    const controller = await opened();
    controller.clickRow(2);
    api.getCommandCatalog.mockResolvedValue({ ...CATALOG, entries: [COMPACT] });
    await controller.catalogUpdated(null);
    expect(controller.palette?.selected).toBe(0);
    api.getCommandCatalog.mockResolvedValue({ ...CATALOG, entries: [] });
    await controller.catalogUpdated({});
    expect(controller.palette?.selected).toBe(0);
  });

  test('with a search that finds nothing, the new docs still replace the old', async () => {
    const controller = await opened();
    controller.setQuery('nothing matches this');
    api.getCommandCatalog.mockResolvedValue(NEWER);
    await controller.catalogUpdated(null);
    expect(controller.palette?.catalog).toBe(NEWER);
    expect(controller.palette?.selected).toBe(0);
  });

  test('the search keeps the focus when it had it', async () => {
    const controller = await opened();
    const el = document.createElement('div');
    const search = document.createElement('input');
    search.className = 'cmdp-search';
    el.append(search);
    document.body.append(el);
    controller.el = el;
    search.focus();
    await controller.catalogUpdated({ cli: 'claude' });
    expect(controller.getSnapshot().focus).toBe('search');
  });

  test("another CLI's docs, a failed read, an empty answer and a palette closed meanwhile leave it as it is", async () => {
    const controller = await opened();
    const before = controller.palette?.catalog;
    await controller.catalogUpdated({ cli: 'codex' });
    expect(api.getCommandCatalog).toHaveBeenCalledTimes(1);
    api.getCommandCatalog.mockRejectedValueOnce(new Error('down'));
    await controller.catalogUpdated({ cli: 'claude' });
    api.getCommandCatalog.mockResolvedValueOnce(null);
    await controller.catalogUpdated({ cli: 'claude' });
    expect(controller.palette?.catalog).toBe(before);
    let late: (catalog: CommandCatalog) => void = () => {};
    api.getCommandCatalog.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const pending = controller.catalogUpdated(null);
    controller.close();
    late(NEWER);
    await pending;
    expect(controller.palette).toBeNull();
  });

  test("a shell's catalog is asked by its CLI", async () => {
    const controller = await opened({ ...CATALOG, target: 'terminal', cli: 'codex' });
    await controller.catalogUpdated(null);
    expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { cli: 'codex', runtime: 'terminal' });
  });
});
