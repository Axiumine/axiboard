// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shortcuts as a page knows them (bindings.ts): the app's first keys until
// the user's arrive, followed as they change, and none while one is recorded.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { commandOf, followKeys, isShortcut, keysNow, pauseShortcuts, sessionStep, shortcutChanges, startShortcuts } from './bindings';
import type { ShortcutChanges } from '../../../common/shortcuts/commands';

let told: (changes: ShortcutChanges) => void;
const api = {
  platform: 'darwin',
  getShortcuts: vi.fn((): Promise<ShortcutChanges> => Promise.resolve({})),
  pauseShortcuts: vi.fn(() => Promise.resolve()),
  onShortcutsChanged: (callback: typeof told) => {
    told = callback;
    return () => {};
  },
};
const press = (key: string, code: string, over: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, code, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  api.platform = 'darwin';
  Object.assign(window, { api });
  shortcutChanges.set({});
  pauseShortcuts(false);
});
afterEach(() => {
  pauseShortcuts(false);
});

test('the first keys, on the Mac and elsewhere', () => {
  expect(commandOf(press('n', 'KeyN', { metaKey: true }))).toBe('new');
  expect(commandOf(press('j', 'KeyJ', { metaKey: true, shiftKey: true }))).toBe('new-menu');
  expect(isShortcut('commands', press('K', 'KeyK', { metaKey: true, shiftKey: true }))).toBe(true);
  expect(isShortcut('improve-prompt', press('K', 'KeyK', { metaKey: true, shiftKey: true }))).toBe(false);
  expect(isShortcut('improve-prompt', press('B', 'KeyB', { metaKey: true, shiftKey: true }))).toBe(true);
  expect(isShortcut('command-palette', press('P', 'KeyP', { metaKey: true, shiftKey: true }))).toBe(true);
  api.platform = 'linux';
  expect(commandOf(press('n', 'KeyN', { ctrlKey: true }))).toBeNull();
  expect(commandOf(press('J', 'KeyJ', { ctrlKey: true, shiftKey: true }))).toBe('new-menu');
});

test('typing is never a shortcut', () => {
  for (const event of [press('n', 'KeyN'), press('N', 'KeyN', { shiftKey: true }), press('Shift', 'ShiftLeft', { shiftKey: true, metaKey: true })]) expect(commandOf(event)).toBeNull();
});

test("the user's keys, as main sends them and as they change", async () => {
  api.getShortcuts.mockResolvedValueOnce({ new: null, fork: 'F6' });
  await startShortcuts();
  expect(commandOf(press('n', 'KeyN', { metaKey: true }))).toBeNull();
  expect(commandOf(press('F6', 'F6'))).toBe('fork');
  told({ fork: 'Cmd+Digit1' });
  expect(commandOf(press('n', 'KeyN', { metaKey: true }))).toBe('new');
  expect(keysNow('fork')).toBe('Cmd+Digit1');
});

test('a page that cannot ask keeps the first keys', async () => {
  api.getShortcuts.mockRejectedValueOnce(new Error('no handler'));
  await startShortcuts();
  expect(keysNow('new')).toBe('Cmd+KeyN');
});

test('while one is recorded no press is a shortcut, here and in the main process; a page that starts records none', async () => {
  pauseShortcuts(true);
  expect(commandOf(press('n', 'KeyN', { metaKey: true }))).toBeNull();
  expect(api.pauseShortcuts).toHaveBeenLastCalledWith(true);
  await startShortcuts();
  expect(api.pauseShortcuts).toHaveBeenLastCalledWith(false);
  expect(commandOf(press('n', 'KeyN', { metaKey: true }))).toBe('new');
});

test("the keys beside a button's name follow the command's", () => {
  const shown: string[] = [];
  followKeys('commands', (keys) => {
    shown.push(keys);
  });
  shortcutChanges.set({ commands: 'Cmd+Digit1' });
  shortcutChanges.set({ commands: null });
  expect(shown).toEqual([' (⇧⌘K)', ' (⌘1)', '']);
  api.platform = 'win32';
  followKeys('improve-prompt', (keys) => {
    shown.push(keys);
  });
  expect(shown.at(-1)).toBe(' (Ctrl+Shift+B)');
});

test('the session to go to: the one before, the one after, none', () => {
  expect(sessionStep(press('{', 'BracketLeft', { metaKey: true, shiftKey: true }))).toBe(-1);
  expect(sessionStep(press('}', 'BracketRight', { metaKey: true, shiftKey: true }))).toBe(1);
  expect(sessionStep(press(']', 'BracketRight', { metaKey: true }))).toBe(0);
});
