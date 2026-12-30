// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions in windows of their own, seen from the main window: the menu items and the actions behind them, the shadow
// terminal under its placeholder, reattaching a session that comes back, its panes, and what main tells the page.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../app/shell/open-session', async () => (await import('./host.scenarios')).factories.openSession());
vi.mock('../dialogs/session-launch', async () => (await import('./host.scenarios')).factories.sessionLaunch());
vi.mock('../../app/shell/projects', async () => (await import('./host.scenarios')).factories.projects());
vi.mock('../../terminal/terminal-gpu', async () => (await import('./host.scenarios')).factories.terminalGpu());
vi.mock('../../terminal/terminal-manager', async () => (await import('./host.scenarios')).factories.terminalManager());
vi.mock('../files/file-panel', async () => (await import('./host.scenarios')).factories.filePanel());
vi.mock('../overview/dock-store', async () => (await import('./host.scenarios')).factories.dock());
vi.mock('../overview/overview', async () => (await import('./host.scenarios')).factories.overview());
vi.mock('../tiles/tile-view', async () => (await import('./host.scenarios')).factories.tileView());
vi.mock('./session-window', async () => (await import('./host.scenarios')).factories.sessionWindow());

import * as host from './host';
import { app, sessionMap } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { api, entry, resetHostWorld, stubs, terminal } from './host.scenarios';
import { first } from '../../../../testing/must';
import { keepOpen } from '../../../../testing/open-session-fake';
import { must } from '../../../../testing/must';

beforeEach(resetHostWorld);

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

test("windows of their own exist only in the main window with the preload's api", () => {
  expect(host.sessionWindowsHere()).toBe(true);
  setProjectWindowInfo({});
  expect(host.sessionWindowsHere()).toBe(false);
  setProjectWindowInfo(null);
  setSessionWindowInfo({ sessionId: 'x' });
  expect(host.sessionWindowsHere()).toBe(false);
  setSessionWindowInfo(null);
  Reflect.deleteProperty(api(), 'openSessionWindow');
  expect(host.sessionWindowsHere()).toBe(false);
  Reflect.deleteProperty(window, 'api');
  expect(host.sessionWindowsHere()).toBe(false);
});

test('an action that fails is reported and its answer is still a promise', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await host.runSessionWindowAction('Thing', () => {
    throw new Error('x');
  });
  expect(warn).toHaveBeenCalledWith('[session window] Thing failed:', expect.any(Error));
  expect(await host.runSessionWindowAction('Ok', () => 5)).toBe(5);
});

test('Open in new window moves a session that exists and is not archived; nothing for another', async () => {
  sessionMap().set('a', { sessionId: 'a' });
  keepOpen('b', { session: { sessionId: 'b' } });
  sessionMap().set('c', { sessionId: 'c', archived: 1 });
  expect(host.popOutSession('a')).toBe(true);
  expect(host.popOutSession('b')).toBe(true);
  expect(host.popOutSession('c')).toBe(false);
  expect(host.popOutSession('zzz')).toBe(false);
  await vi.waitFor(() => expect(api().openSessionWindow).toHaveBeenCalledTimes(2));
  expect(api().openSessionWindow).toHaveBeenCalledWith('a');
  setProjectWindowInfo({});
  expect(host.popOutSession('a')).toBe(false);
});

test("Show window brings the session's window forward", async () => {
  await host.showSessionWindow('a');
  expect(api().focusSessionWindow).toHaveBeenCalledWith('a');
});

test('Bring back closes the window; with none to close the session is reattached here if it runs', async () => {
  await host.bringBackSession('a');
  expect(api().closeSessionWindow).toHaveBeenCalledWith('a');
  expect(api().openTerminal).not.toHaveBeenCalled();

  api().closeSessionWindow.mockResolvedValue(false);
  await host.bringBackSession('a');
  expect(api().openTerminal).not.toHaveBeenCalled();
  app.activePtyIds = new Set(['a']);
  keepOpen('a', entry('a'));
  await host.bringBackSession('a');
  expect(api().openTerminal).toHaveBeenCalledTimes(1);
});

test('the menu items: Open in new window, or Show window and Bring back for a session in a window; none otherwise', async () => {
  expect(host.sessionWindowMenuItems(null)).toEqual([]);
  expect(host.sessionWindowMenuItems({ sessionId: '' })).toEqual([]);
  expect(host.sessionWindowMenuItems({ sessionId: 'a', archived: 1 })).toEqual([]);
  setProjectWindowInfo({});
  expect(host.sessionWindowMenuItems({ sessionId: 'a' })).toEqual([]);
  setProjectWindowInfo(null);

  sessionMap().set('a', { sessionId: 'a' });
  const open = must(host.sessionWindowMenuItems({ sessionId: 'a' }).at(0));
  expect(open.label).toBe('Open in new window');
  expect(open.icon).toContain('svg');
  open.onClick();
  await vi.waitFor(() => expect(api().openSessionWindow).toHaveBeenCalledWith('a'));

  keepOpen('a', entry('a', { shadow: true }));
  const items = host.sessionWindowMenuItems({ sessionId: 'a' });
  expect(items.map((i) => i.label)).toEqual(['Show window', 'Bring back']);
  await items[0]?.onClick();
  expect(api().focusSessionWindow).toHaveBeenCalledWith('a');
  await items[1]?.onClick();
  expect(api().closeSessionWindow).toHaveBeenCalledWith('a');
});

test('a placeholder button draws its label, calls its action and keeps the click to itself', () => {
  const onClick = vi.fn();
  const outer = vi.fn();
  const button = host.popOutButton('x-class', 'Label', onClick);
  const holder = document.createElement('div');
  holder.addEventListener('click', outer);
  holder.appendChild(button);
  expect(button.className).toBe('x-class tile-resume-btn');
  expect(button.textContent).toBe('Label');
  button.click();
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});

test("the placeholder's buttons bring the session back or show its window, and drag events stop on it", async () => {
  const e = entry('a');
  const placeholder = host.buildPopOutPlaceholder(e);
  document.body.appendChild(placeholder);
  expect(placeholder.className).toBe('session-popout-placeholder');
  expect(placeholder.textContent).toContain('In its own window');
  fireEvent.click(first(placeholder, '.session-popout-show'));
  await vi.waitFor(() => expect(api().focusSessionWindow).toHaveBeenCalledWith('a'));
  fireEvent.click(first(placeholder, '.session-popout-back'));
  await vi.waitFor(() => expect(api().closeSessionWindow).toHaveBeenCalledWith('a'));
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    const outer = vi.fn();
    document.body.addEventListener(type, outer);
    placeholder.dispatchEvent(new Event(type, { bubbles: true }));
    document.body.removeEventListener(type, outer);
    expect(outer).not.toHaveBeenCalled();
  }
});

test('a session shown in another window is a shadow under a placeholder, the terminal held out of the GPU', () => {
  const e = entry('a', { closed: true });
  host.markPoppedOut(e);
  expect(e.shadow).toBe(true);
  expect(e.closed).toBe(false);
  expect(stubs.muteTerminalInput).toHaveBeenCalledWith(e);
  expect(e.element.classList.contains('popped-out')).toBe(true);
  expect(stubs.gpuHold).toHaveBeenCalledWith('a', true, e.terminal);
  expect(e.element.querySelector('.session-popout-placeholder')).toBe(e.popOutPlaceholder);
  expect(stubs.refreshTileHeaderButtons).toHaveBeenCalledTimes(1);

  host.markPoppedOut(e);
  expect(e.element.querySelectorAll('.session-popout-placeholder')).toHaveLength(1);
});

test("an Overview card's window button says Show window while its session is in a window of its own", () => {
  const card = document.createElement('div');
  card.className = 'ov-card';
  card.innerHTML = '<button class="ov-btn-window" title="Open in new window"></button>';
  const e = entry('a');
  card.appendChild(e.element);
  const button = must(card.querySelector('button'));
  keepOpen('a', e);
  host.markPoppedOut(e);
  expect([button.title, button.getAttribute('aria-label')]).toEqual(['Show window', 'Show window']);
  host.paintCardWindowButton(card, 'a');
  expect(button.title).toBe('Show window');
  host.clearPoppedOut(e);
  expect(button.title).toBe('Open in new window');
  host.paintCardWindowButton(document.createElement('div'), 'a');
});

test('the keys go to the placeholder, not to the terminal under it', () => {
  const e = entry('a');
  host.markPoppedOut(e);
  // On Show window: an Enter typed for the terminal must not bring the session back and close its window.
  const button = must(e.popOutPlaceholder?.querySelector<HTMLElement>('.session-popout-show'));
  e.terminal.textarea.dispatchEvent(new Event('focus'));
  expect(document.activeElement).toBe(button);
  e.shadow = false;
  button.blur();
  e.terminal.textarea.dispatchEvent(new Event('focus'));
  expect(document.activeElement).not.toBe(button);
});

test('a shadow made while the focus is inside moves it to the placeholder at once; no GPU, no textarea, no problem', () => {
  stubs.gpu.current = null;
  const e = entry('a', { terminal: terminal({ textarea: undefined }) });
  const inner = document.createElement('input');
  e.element.appendChild(inner);
  inner.focus();
  host.markPoppedOut(e);
  expect(stubs.gpuHold).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(e.popOutPlaceholder?.querySelector('.session-popout-show'));
  e.popOutPlaceholder = null;
  e.popOutFocusGuard?.();
});

test('clearing a shadow takes the placeholder away and gives the terminal back to the GPU; a terminal that is not a shadow is left', () => {
  const e = entry('a');
  host.clearPoppedOut(e);
  expect(stubs.muteTerminalInput).not.toHaveBeenCalled();
  host.markPoppedOut(e);
  stubs.refreshTileHeaderButtons.mockClear();
  host.clearPoppedOut(e);
  expect(e.shadow).toBe(false);
  expect(e.element.classList.contains('popped-out')).toBe(false);
  expect(e.element.querySelector('.session-popout-placeholder')).toBeNull();
  expect(e.popOutPlaceholder).toBeNull();
  expect(stubs.gpuHold).toHaveBeenLastCalledWith('a', false, e.terminal);
  expect(stubs.refreshTileHeaderButtons).toHaveBeenCalledTimes(1);

  stubs.gpu.current = null;
  const bare = entry('b', { shadow: true });
  host.clearPoppedOut(bare);
  expect(bare.shadow).toBe(false);
});

test('the terminal here is the one it has, else one made hidden and marked as never fitted', () => {
  const have = entry('a');
  keepOpen('a', have);
  expect(host.terminalHere('a')).toBe(have);
  expect(host.terminalHere('nobody')).toBeNull();
  expect(stubs.createTerminalEntry).not.toHaveBeenCalled();
  sessionMap().set('s', { sessionId: 's' });
  const made = entry('s');
  stubs.createTerminalEntry.mockReturnValue(made);
  expect(host.terminalHere('s')).toBe(made);
  expect(made.unfitted).toBe(true);
  stubs.createTerminalEntry.mockReturnValue(null);
  expect(host.terminalHere('s')).toBeNull();
});

test('a terminal never fitted counts as laid out after its first resize', () => {
  host.markUnfitted(null);
  host.markUnfitted(undefined);
  const known = entry('k', { unfitted: false });
  host.markUnfitted(known);
  expect(known.unfitted).toBe(false);

  const dispose = vi.fn();
  let resized: () => void = () => {};
  const e = entry('a', {
    terminal: terminal({
      onResize: (cb: () => void) => {
        resized = cb;
        return { dispose };
      },
    }),
  });
  host.markUnfitted(e);
  expect(e.unfitted).toBe(true);
  resized();
  expect(e.unfitted).toBe(false);
  expect(dispose).toHaveBeenCalledTimes(1);

  const plain = entry('b');
  host.markUnfitted(plain);
  expect(plain.unfitted).toBe(true);
  const noDispose = entry('c', {
    terminal: terminal({
      onResize: (cb: () => void) => {
        resized = cb;
        return undefined;
      },
    }),
  });
  host.markUnfitted(noDispose);
  resized();
  expect(noDispose.unfitted).toBe(false);
  const bareDisposable = entry('d', {
    terminal: terminal({
      onResize: (cb: () => void) => {
        resized = cb;
        return {};
      },
    }),
  });
  host.markUnfitted(bareDisposable);
  resized();
  expect(bareDisposable.unfitted).toBe(false);
});

test('a terminal a layout here already sized is not marked, though never marked before', () => {
  for (const size of [{ cols: 120 }, { rows: 40 }]) {
    const onResize = vi.fn();
    const sized = entry('z', { terminal: terminal({ ...size, onResize }) });
    host.markUnfitted(sized);
    expect(sized.unfitted).toBeUndefined();
    expect(onResize).not.toHaveBeenCalled();
  }
});
