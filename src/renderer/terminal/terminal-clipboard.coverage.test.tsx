// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copy and paste in a terminal: the keys off the Mac, and the right-click menu. xterm is a fake.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { apiCalls, calls, FakeTerminal, installTerminalWorld, removeTerminalWorld, xtermOf } from '../../../testing/terminal-world';
import { need } from '../../../testing/need-value';
import * as platform from './platform';
import { attachTerminalMenu, copyPasteKey } from './terminal-clipboard';

const asking = vi.hoisted(() => ({ can: false, item: vi.fn(() => ({ label: 'Ask an agent' })) }));
vi.mock('../views/agent-profiles/ask-dialog', () => ({ canAsk: () => asking.can }));
vi.mock('../views/agent-profiles/ask-menu', () => ({ askMenuItem: asking.item }));

let terminal: FakeTerminal;

const key = (init: Partial<KeyboardEvent> & { key: string }) => copyPasteKey({ type: 'keydown', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, ...init }, terminal);

beforeEach(() => {
  installTerminalWorld({ platform: 'linux' });
  vi.spyOn(platform, 'isMac').mockReturnValue(false);
  terminal = new FakeTerminal();
});
afterEach(() => {
  removeTerminalWorld();
  vi.restoreAllMocks();
});

describe('the copy and paste keys off the Mac', () => {
  test('Ctrl+V and Ctrl+Shift+V are left to the paste of the edit menu', () => {
    expect(key({ key: 'v' })).toBe(false);
    expect(key({ key: 'V', shiftKey: true })).toBe(false);
    expect(apiCalls('writeClipboard')).toEqual([]);
  });

  test('Ctrl+C copies a selection, on keydown only, and without one it reaches xterm as the interrupt', () => {
    terminal.selection = 'picked';
    expect(key({ key: 'c' })).toBe(false);
    expect(key({ key: 'c', type: 'keyup' })).toBe(false);
    expect(apiCalls('writeClipboard')).toEqual([['picked']]);
    terminal.selection = '';
    expect(key({ key: 'c' })).toBeNull();
  });

  test('Ctrl+Shift+C copies a selection and never interrupts, with or without one', () => {
    terminal.selection = 'picked';
    expect(key({ key: 'C', shiftKey: true })).toBe(false);
    expect(key({ key: 'C', shiftKey: true, type: 'keyup' })).toBe(false);
    expect(apiCalls('writeClipboard')).toEqual([['picked']]);
    terminal.selection = '';
    expect(key({ key: 'C', shiftKey: true })).toBe(false);
    expect(apiCalls('writeClipboard')).toHaveLength(1);
  });

  test('other keys, Alt or Meta chords, a missing Ctrl and the Mac are not its concern', () => {
    expect(key({ key: 'x', shiftKey: true })).toBeNull();
    expect(key({ key: 'c', altKey: true })).toBeNull();
    expect(key({ key: 'v', metaKey: true })).toBeNull();
    expect(key({ key: 'v', ctrlKey: false })).toBeNull();
    vi.spyOn(platform, 'isMac').mockReturnValue(true);
    expect(key({ key: 'v' })).toBeNull();
  });
});

describe('the right-click menu', () => {
  let container: HTMLElement;
  const rows = () => [...document.querySelectorAll<HTMLElement>('.ctx-menu .ctx-item')];
  const row = (index: number) => need(rows()[index], `menu row ${index}`);
  const labels = () => rows().map((row) => row.querySelector('.ctx-label')?.textContent);
  const rightClick = (init: MouseEventInit = {}) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40, ...init });
    container.dispatchEvent(event);
    return event;
  };
  const clipboardReads = (read: () => Promise<string>) => Object.defineProperty(navigator, 'clipboard', { value: { readText: read }, configurable: true });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    attachTerminalMenu(xtermOf(terminal), container, () => 's1');
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
    document.querySelectorAll('.ctx-menu').forEach((menu) => menu.remove());
  });

  test('offers Copy, Paste and Select All, with the keys of the platform, and Copy only when something is selected', () => {
    expect(rightClick().defaultPrevented).toBe(true);
    expect(labels()).toEqual(['Copy', 'Paste', 'Select All']);
    expect(row(0).classList.contains('disabled')).toBe(true);
    expect(rows().map((row) => row.querySelector('.ctx-hint')?.textContent)).toEqual(['Ctrl+Shift+C', 'Ctrl+Shift+V', undefined]);
    terminal.selection = 'picked';
    rightClick();
    expect(row(0).classList.contains('disabled')).toBe(false);
  });

  test('shows the Mac keys on the Mac', () => {
    vi.spyOn(platform, 'isMac').mockReturnValue(true);
    rightClick();
    expect(rows().map((row) => row.querySelector('.ctx-hint')?.textContent)).toEqual(['⌘C', '⌘V', undefined]);
  });

  test('Copy writes the selection, and Select All selects', () => {
    terminal.selection = 'picked';
    rightClick();
    row(0).click();
    expect(apiCalls('writeClipboard')).toEqual([['picked']]);
    rightClick();
    row(2).click();
    expect(calls('selectAll')).toEqual([[]]);
  });

  test('Paste types the clipboard into the terminal, and an empty clipboard types nothing', async () => {
    clipboardReads(() => Promise.resolve('from clipboard'));
    rightClick();
    row(1).click();
    await vi.waitFor(() => expect(terminal.pasted).toEqual(['from clipboard']));
    clipboardReads(() => Promise.resolve(''));
    rightClick();
    row(1).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(terminal.pasted).toEqual(['from clipboard']);
  });

  test('Paste types nothing, and does not fail, when the browser will not read the clipboard', async () => {
    clipboardReads(() => Promise.reject(new Error('denied')));
    rightClick();
    row(1).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(terminal.pasted).toEqual([]);
  });

  test('with a selection, a window that can ask offers to ask an agent about it, for this session', () => {
    asking.can = true;
    rightClick();
    expect(labels()).toEqual(['Copy', 'Paste', 'Select All']);
    terminal.selection = 'picked';
    rightClick();
    expect(labels()).toContain('Ask an agent');
    expect(asking.item).toHaveBeenCalledWith({ selection: 'picked', fromSessionId: 's1' });
    asking.can = false;
  });

  test('a program that asked for the mouse keeps the right-click; Shift+right-click still opens the menu', () => {
    terminal.modes.mouseTrackingMode = 'any';
    expect(rightClick().defaultPrevented).toBe(false);
    expect(rows()).toHaveLength(0);
    expect(rightClick({ shiftKey: true }).defaultPrevented).toBe(true);
    expect(labels()).toEqual(['Copy', 'Paste', 'Select All']);
  });
});
