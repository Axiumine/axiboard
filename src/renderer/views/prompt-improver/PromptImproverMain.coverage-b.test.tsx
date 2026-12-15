// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The improver set up on the main window (setupPromptImproverMain): its button in the terminal header, Ctrl or Cmd+Shift+P,
// the settings and the apply requests of a window of its own, what the overlay asks of the page when it closes or replaces.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { improverMain, paletteCalls, PromptImproverOverlay, setupPromptImproverMain } from './PromptImproverMain';

const RULE = '─'.repeat(100);

/** An xterm stand-in whose screen is `lines` (plain text), as rowsFromXterm reads it. */
function terminal(lines: string[]) {
  const cell = (ch: string) => ({ getWidth: () => 1, getChars: () => ch, isDim: () => 0, isBold: () => 0, isInverse: () => 0, isFgDefault: () => true, getFgColor: () => 0 });
  return {
    cols: 100,
    rows: lines.length,
    focus: vi.fn(),
    buffer: { active: { baseY: 0, getLine: (y: number) => {
      const text = lines.at(y);
      if (text === undefined) return undefined;
      const chars = Array.from(text);
      return { length: chars.length, getCell: (x: number) => cell(chars[x] ?? ' ') };
    } } },
  };
}

const screen = (prompt: string): string[] => ['  Some answer', '', RULE, `❯ ${prompt}`, RULE, '  Model: Opus'];
const saved = { target: paletteCalls.commandCatalogTarget, state: paletteCalls.commandCatalogState, focus: paletteCalls.focusCommandTerminal, show: paletteCalls.showSession };

type Listener<T> = (value: T) => void;

/** The listener the setup gave to a subscription of the stand-in api. */
function listenerOf<T>(mock: { mock: { calls: unknown[][] } }): Listener<T> {
  const listener = mock.mock.calls.at(0)?.at(0);
  if (typeof listener !== 'function') throw new Error('nothing subscribed');
  return listener as Listener<T>;
}

/** What the page last told main about an apply request. */
function lastAnswer(): { id: unknown; ok: unknown; error: unknown } {
  const [id, result] = api.promptImproverApplied.mock.lastCall ?? [];
  const { ok, error } = (result ?? {}) as { ok?: unknown; error?: unknown };
  return { id, ok, error };
}
const api = {
  platform: 'linux',
  getPromptImproverSettings: vi.fn<() => Promise<unknown>>(),
  onPromptImproverSettingsChanged: vi.fn<(listener: Listener<unknown>) => unknown>(),
  onPromptImproverApplyRequest: vi.fn<(listener: Listener<unknown>) => unknown>(),
  promptImproverApplied: vi.fn<(id: string | undefined, result: unknown) => void>(),
  sendInput: vi.fn<(id: string, text: string) => void>(),
  cancelPromptImprovement: vi.fn(() => Promise.resolve({ ok: true })),
};

let state: string;
let target: { sessionId: string; session: Record<string, unknown>; entry: unknown } | null;
const focused: string[] = [];
let setup: ReturnType<typeof setupPromptImproverMain>;

const settings = (enabled = true) => ({ settings: { enabled, engine: 'session', context: 'recent' } });

beforeEach(() => {
  document.body.innerHTML = '';
  state = 'idle';
  focused.length = 0;
  const entry = { session: { sessionId: 's1', runtime: 'claude', name: 'Fix it', projectPath: '/home/user/demo' }, terminal: terminal(screen('make it faster')) };
  openSessions.set('s1', entry as never);
  app.activeSessionId = 's1';
  app.activePtyIds = new Set(['s1']);
  target = { sessionId: 's1', session: entry.session, entry };
  paletteCalls.commandCatalogTarget = () => target as never;
  paletteCalls.commandCatalogState = () => state;
  paletteCalls.focusCommandTerminal = (id) => { focused.push(id); };
  paletteCalls.showSession = vi.fn();
  api.getPromptImproverSettings.mockResolvedValue(settings());
  window.api = api as unknown as typeof window.api;
});

afterEach(() => {
  setup.dispose();
  Object.assign(paletteCalls, { commandCatalogTarget: saved.target, commandCatalogState: saved.state, focusCommandTerminal: saved.focus, showSession: saved.show });
  openSessions.clear();
  sessionMap().clear();
  vi.clearAllMocks();
});

const header = (): HTMLElement => {
  document.body.insertAdjacentHTML('beforeend', '<div id="terminal-header-controls"><button id="command-catalog-btn"></button><button id="after"></button></div>');
  return document.getElementById('terminal-header-controls') as HTMLElement;
};
const button = (): HTMLElement => document.getElementById('prompt-improver-btn') as HTMLElement;
const press = (init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { code: 'KeyP', shiftKey: true, ctrlKey: true, bubbles: true, cancelable: true, ...init });
  act(() => { document.dispatchEvent(event); });
  return event;
};

describe('the functions the shell calls', () => {
  test('they are there after the setup, and gone after the dispose', () => {
    setup = setupPromptImproverMain();
    expect(improverMain()).not.toBeNull();
    setup.dispose();
    expect(improverMain()).toBeNull();
    setup = setupPromptImproverMain();
  });

  test('a session can be improved when the settings are on and its CLI is one of the improver\'s', () => {
    setup = setupPromptImproverMain();
    const can = improverMain()?.sessionCanImprove;
    expect(can?.({ runtime: 'claude' })).toBe(false);
    setup.controller.settings = { enabled: false } as never;
    expect(can?.({ runtime: 'claude' })).toBe(false);
    setup.controller.settings = { enabled: true } as never;
    expect(can?.({ runtime: 'claude' })).toBe(true);
    expect(can?.({})).toBe(true);
    expect(can?.({ runtime: 'codex' })).toBe(true);
    expect(can?.({ runtime: 'vim' })).toBe(false);
    expect(can?.({ runtime: 'claude', type: 'terminal' })).toBe(false);
    expect(can?.(null)).toBe(false);
    expect(can?.(undefined)).toBe(false);
  });

  test('the shortcut is Ctrl+Shift+P, or Cmd+Shift+P on a Mac', () => {
    setup = setupPromptImproverMain();
    const isKey = improverMain()?.isPromptImproverKey;
    const event = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { code: 'KeyP', shiftKey: true, ...init });
    expect(isKey?.(event({ ctrlKey: true }))).toBe(true);
    expect(isKey?.(event({ ctrlKey: true, metaKey: true }))).toBe(false);
    expect(isKey?.(event({ metaKey: true }))).toBe(false);
    expect(isKey?.(event({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isKey?.(new KeyboardEvent('keydown', { code: 'KeyP', ctrlKey: true }))).toBe(false);
    expect(isKey?.(new KeyboardEvent('keydown', { code: 'KeyQ', ctrlKey: true, shiftKey: true }))).toBe(false);
    api.platform = 'darwin';
    expect(isKey?.(event({ metaKey: true }))).toBe(true);
    expect(isKey?.(event({ metaKey: true, ctrlKey: true }))).toBe(false);
    expect(isKey?.(event({ ctrlKey: true }))).toBe(false);
    api.platform = 'linux';
  });
});

describe('the button in the terminal header', () => {
  test('without a header there is no button', async () => {
    setup = setupPromptImproverMain();
    await improverMain()?.initPromptImprover();
    expect(button()).toBeNull();
    expect(api.getPromptImproverSettings).not.toHaveBeenCalled();
  });

  test('it goes after the Commands button, with the shortcut in its title, and shows for a session that can be improved', async () => {
    setup = setupPromptImproverMain();
    const controls = header();
    await improverMain()?.initPromptImprover();
    expect(controls.children[1]).toBe(button());
    expect(button().title).toBe('Improve prompt (Ctrl+Shift+P)');
    expect(button().style.display).toBe('');
    await improverMain()?.initPromptImprover();
    expect(controls.querySelectorAll('#prompt-improver-btn')).toHaveLength(1);
    act(() => { button().click(); });
    expect(setup.controller.dialog).not.toBeNull();
  });

  test('on a Mac its title names the keys of a Mac', async () => {
    api.platform = 'darwin';
    setup = setupPromptImproverMain();
    header();
    await improverMain()?.initPromptImprover();
    expect(button().title).toBe('Improve prompt (⌘⇧P)');
    api.platform = 'linux';
  });

  test('without a Commands button it goes before the Files or the Stop button, or last', async () => {
    setup = setupPromptImproverMain();
    document.body.insertAdjacentHTML('beforeend', '<div id="terminal-header-controls"><i id="a"></i><button id="project-files-btn"></button></div>');
    await improverMain()?.initPromptImprover();
    expect(button().nextElementSibling?.id).toBe('project-files-btn');
    button().remove();
    document.getElementById('project-files-btn')?.setAttribute('id', 'terminal-stop-btn');
    const second = setupPromptImproverMain();
    await improverMain()?.initPromptImprover();
    expect(button().nextElementSibling?.id).toBe('terminal-stop-btn');
    second.dispose();
    document.body.innerHTML = '<div id="terminal-header-controls"><i></i></div>';
    setup.dispose();
    setup = setupPromptImproverMain();
    await improverMain()?.initPromptImprover();
    expect(document.getElementById('terminal-header-controls')?.lastElementChild).toBe(button());
  });

  test('the button hides when the settings cannot be read, or the session cannot be improved', async () => {
    setup = setupPromptImproverMain();
    header();
    api.getPromptImproverSettings.mockRejectedValueOnce(new Error('offline'));
    await improverMain()?.initPromptImprover();
    expect(setup.controller.settings).toBeNull();
    expect(button().style.display).toBe('none');
    api.getPromptImproverSettings.mockResolvedValueOnce(null);
    button().remove();
    const again = setupPromptImproverMain();
    await improverMain()?.initPromptImprover();
    expect(again.controller.settings).toBeNull();
    again.dispose();
  });

  test('updating shows the button for a session that can be improved and hides it for a terminal or no target', async () => {
    setup = setupPromptImproverMain();
    header();
    await improverMain()?.initPromptImprover();
    target = { ...(target as NonNullable<typeof target>), session: { sessionId: 's1', type: 'terminal' } };
    improverMain()?.updatePromptImproverButton();
    expect(button().style.display).toBe('none');
    target = null;
    improverMain()?.updatePromptImproverButton();
    expect(button().style.display).toBe('none');
  });

  test('the cards of the grid show their button for a session that can be improved', () => {
    setup = setupPromptImproverMain();
    setup.controller.settings = { enabled: true } as never;
    sessionMap().set('s2', { sessionId: 's2', runtime: 'codex' });
    openSessions.set('s3', { session: { sessionId: 's3', runtime: 'claude' } } as never);
    for (const id of ['s2', 's3', 's4', '']) {
      const card = document.createElement('button');
      card.className = 'grid-card-improve-btn';
      card.dataset.sessionId = id;
      document.body.append(card);
    }
    improverMain()?.updatePromptImproverButton();
    const display = [...document.querySelectorAll<HTMLElement>('.grid-card-improve-btn')].map(btn => btn.style.display);
    expect(display).toEqual(['', '', 'none', 'none']);
  });
});

describe('opening the window', () => {
  test('it shows the prompt read from the terminal and the name of the session', () => {
    setup = setupPromptImproverMain();
    setup.controller.settings = { enabled: true, engine: 'session', context: 'recent' } as never;
    improverMain()?.openPromptImprover();
    expect(setup.controller.dialog).toMatchObject({ sessionId: 's1', cli: 'claude', title: 'Fix it', folder: 'user/demo', original: 'make it faster' });
    const open = setup.controller.dialog;
    improverMain()?.openPromptImprover();
    expect(setup.controller.dialog).toBe(open);
  });

  test('a session that cannot be improved opens nothing', () => {
    setup = setupPromptImproverMain();
    improverMain()?.openPromptImprover();
    expect(setup.controller.dialog).toBeNull();
    setup.controller.settings = { enabled: true } as never;
    target = null;
    improverMain()?.openPromptImprover();
    expect(setup.controller.dialog).toBeNull();
  });

  test('a session with no CLI named is Claude', () => {
    setup = setupPromptImproverMain();
    setup.controller.settings = { enabled: true } as never;
    target = { sessionId: 's1', session: { sessionId: 's1' }, entry: null };
    improverMain()?.openPromptImprover();
    expect(setup.controller.dialog?.cli).toBe('claude');
    expect(setup.controller.dialog?.read.confident).toBe(false);
  });

  test('Ctrl+Shift+P opens it and closes it, once per key press', () => {
    setup = setupPromptImproverMain();
    setup.controller.settings = { enabled: true } as never;
    expect(press({ ctrlKey: false }).defaultPrevented).toBe(false);
    expect(press({}).defaultPrevented).toBe(true);
    expect(setup.controller.dialog).not.toBeNull();
    press({});
    expect(setup.controller.dialog).toBeNull();
  });

  test('the key of another window\'s listener, already handled, is left alone', () => {
    setup = setupPromptImproverMain();
    setup.controller.settings = { enabled: true } as never;
    const event = new KeyboardEvent('keydown', { code: 'KeyP', shiftKey: true, ctrlKey: true, bubbles: true, cancelable: true });
    Object.assign(event, { _promptImproverHandled: true });
    act(() => { document.dispatchEvent(event); });
    expect(setup.controller.dialog).toBeNull();
  });
});

describe('what main tells the window', () => {
  test('a change of the settings is taken at once', () => {
    setup = setupPromptImproverMain();
    header();
    const listener = listenerOf<unknown>(api.onPromptImproverSettingsChanged);
    act(() => { listener({ enabled: true }); });
    expect(setup.controller.settings).toEqual({ enabled: true });
  });

  test('an apply request from a window of its own is typed into the session and answered', () => {
    setup = setupPromptImproverMain();
    const listener = listenerOf<unknown>(api.onPromptImproverApplyRequest);
    listener({ id: 'r1', sessionId: 's1', cli: 'claude', how: 'insert', readText: '', readConfident: false, text: 'Better' });
    expect(api.sendInput).toHaveBeenCalledWith('s1', 'Better');
    expect(lastAnswer()).toEqual({ id: 'r1', ok: true, error: undefined });
    listener({ id: 'r2', sessionId: 'gone', text: 'x' });
    expect(lastAnswer()).toMatchObject({ id: 'r2', ok: false });
    expect(String(lastAnswer().error)).toContain('not open');
    listener(null);
    expect(lastAnswer()).toMatchObject({ id: undefined, ok: false });
  });

  test('a request that throws is answered with the message of the failure, or the failure as text', () => {
    setup = setupPromptImproverMain();
    const listener = listenerOf<unknown>(api.onPromptImproverApplyRequest);
    const fail = (value: unknown) => () => { throw value; };
    paletteCalls.focusCommandTerminal = fail(new Error('no focus'));
    listener({ id: 'r3', sessionId: 's1', how: 'insert', text: 'x' });
    expect(lastAnswer()).toEqual({ id: 'r3', ok: false, error: 'no focus' });
    paletteCalls.focusCommandTerminal = fail('plain text');
    listener({ id: 'r4', sessionId: 's1', how: 'insert', text: 'x' });
    expect(lastAnswer()).toEqual({ id: 'r4', ok: false, error: 'plain text' });
    paletteCalls.focusCommandTerminal = fail(new Error(''));
    listener({ id: 'r5', sessionId: 's1', how: 'insert', text: 'x' });
    expect(lastAnswer()).toEqual({ id: 'r5', ok: false, error: 'Error' });
  });

  test('a page whose api does not know the subscriptions still sets up', () => {
    const bare = { platform: 'linux' };
    window.api = bare as unknown as typeof window.api;
    setup = setupPromptImproverMain();
    expect(improverMain()).not.toBeNull();
  });

  test('disposing calls what the subscriptions returned', () => {
    const off = vi.fn();
    api.onPromptImproverSettingsChanged.mockReturnValueOnce(off);
    setup = setupPromptImproverMain();
    setup.dispose();
    expect(off).toHaveBeenCalledTimes(1);
    setup = setupPromptImproverMain();
  });
});

describe('the overlay and what the dialog asks of the page', () => {
  const open = (extra: Record<string, unknown> = {}): void => {
    setup = setupPromptImproverMain();
    setup.controller.settings = { enabled: true, engine: 'session', context: 'recent' } as never;
    render(<PromptImproverOverlay controller={setup.controller} />);
    act(() => { improverMain()?.openPromptImprover(); });
    Object.assign(setup.controller.dialog ?? {}, extra);
  };

  test('nothing is drawn until a dialog is open, then the dialog is in the page', () => {
    setup = setupPromptImproverMain();
    render(<PromptImproverOverlay controller={setup.controller} />);
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
    setup.controller.settings = { enabled: true } as never;
    act(() => { improverMain()?.openPromptImprover(); });
    expect(document.querySelector('.gg-dialog-overlay .pi-dialog')).not.toBeNull();
    expect(document.querySelector<HTMLTextAreaElement>('#pi-source')?.value).toBe('make it faster');
  });

  test('closing it gives the terminal the keyboard back, unless it was closed to open a window', () => {
    open();
    act(() => { setup.controller.close(); });
    expect(focused).toEqual(['s1']);
    act(() => { improverMain()?.openPromptImprover(); });
    act(() => { setup.controller.close({ focus: false }); });
    expect(focused).toEqual(['s1']);
  });

  test('Replace is blocked while the CLI waits, works, or the prompt changed', () => {
    open({ improved: 'Better prompt', ms: 1200 });
    const blockerOf = (): string | null => setup.controller.host.replaceBlocker(setup.controller.dialog as NonNullable<typeof setup.controller.dialog>);
    expect(blockerOf()).toBeNull();
    state = 'attention';
    expect(blockerOf()).toBe('The CLI is waiting for your answer.');
    state = 'busy';
    expect(blockerOf()).toContain('working');
    state = 'idle';
    const d = setup.controller.dialog as NonNullable<typeof setup.controller.dialog>;
    d.read = { text: 'make it faster', confident: false };
    expect(blockerOf()).toContain('could not be read for sure');
    d.read = { text: 'old text', confident: true };
    expect(blockerOf()).toContain('changed since it was read');
    openSessions.delete('s1');
    d.read = { text: 'make it faster', confident: true };
    d.entry = null;
    expect(blockerOf()).toContain('changed since it was read');
  });

  test('Insert types the improved prompt into the session', async () => {
    open();
    const d = setup.controller.dialog as NonNullable<typeof setup.controller.dialog>;
    d.improved = 'Better prompt';
    await act(async () => { await setup.controller.apply(d, 'insert'); });
    expect(api.sendInput).toHaveBeenCalledWith('s1', 'Better prompt');
    expect(setup.controller.dialog).toBeNull();
  });
});
