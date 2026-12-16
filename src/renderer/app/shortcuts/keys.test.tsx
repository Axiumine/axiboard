// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A combination of keys as the shortcuts keep it, compare it and show it
// (src/common/shortcuts/keys.ts), and which ones Settings refuses or warns about.
import { expect, test } from 'vitest';
import { isKeys, keysOf, refusal, showKeys, usedByTerminal } from '../../../common/shortcuts/keys';
import type { Press } from '../../../common/shortcuts/keys';

const press = (over: Press): Press => ({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over });

test('a press is written with its modifiers in one order, then its key', () => {
  expect(keysOf(press({ key: 'n', code: 'KeyN', metaKey: true }))).toBe('Cmd+KeyN');
  expect(keysOf(press({ key: 'N', code: 'KeyN', shiftKey: true, ctrlKey: true }))).toBe('Ctrl+Shift+KeyN');
  expect(keysOf(press({ key: '{', code: 'BracketLeft', shiftKey: true, altKey: true, ctrlKey: true, metaKey: true }))).toBe('Cmd+Ctrl+Alt+Shift+BracketLeft');
  expect(keysOf(press({ key: 'F5', code: 'F5' }))).toBe('F5');
});

test('a letter is the one the keyboard types, wherever the layout puts it', () => {
  // The key where a US keyboard has Q types A on a French one.
  expect(keysOf(press({ key: 'a', code: 'KeyQ', metaKey: true }))).toBe('Cmd+KeyA');
  // Not a Latin letter (Russian, or Option on the Mac): the place of the key.
  expect(keysOf(press({ key: 'т', code: 'KeyN', ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+KeyN');
  // A page's own event may have no code.
  expect(keysOf(press({ key: 'g', metaKey: true }))).toBe('Cmd+KeyG');
});

test('a modifier alone, or a key without a name, is no combination', () => {
  for (const code of ['MetaLeft', 'ControlRight', 'AltLeft', 'ShiftLeft', 'CapsLock', 'Fn', '']) {
    expect(keysOf(press({ key: 'Dead', code, metaKey: true })), code).toBeNull();
  }
});

test('only what keysOf writes is read back', () => {
  for (const keys of ['Cmd+KeyN', 'Ctrl+Shift+BracketLeft', 'F12', 'Cmd+Ctrl+Alt+Shift+Digit1']) expect(isKeys(keys), keys).toBe(true);
  for (const keys of ['', 'KeyN+Cmd', 'Shift+Cmd+KeyN', 'Cmd+', 'Cmd+n', 'Cmd+ShiftLeft', null, 7, {}]) expect(isKeys(keys), JSON.stringify(keys)).toBe(false);
});

test('shown as each system writes it', () => {
  expect(showKeys('Cmd+Shift+KeyN', true)).toBe('⇧⌘N');
  expect(showKeys('Cmd+Ctrl+Alt+Shift+BracketLeft', true)).toBe('⌃⌥⇧⌘[');
  expect(showKeys('Ctrl+Shift+KeyN', false)).toBe('Ctrl+Shift+N');
  expect(showKeys('Ctrl+Alt+Digit1', false)).toBe('Ctrl+Alt+1');
  expect(showKeys('Cmd+KeyE', false)).toBe('Win+E');
  expect(showKeys('F5', true)).toBe('F5');
  expect(showKeys('Cmd+NumpadAdd', true)).toBe('⌘NumpadAdd');
  expect(showKeys(null, true)).toBe('');
});

test('a key that types, moves or edits is refused, with the reason', () => {
  for (const mac of [true, false]) {
    expect(refusal('KeyN', mac)).toMatch(/Hold/);
    expect(refusal('Shift+KeyN', mac)).toMatch(/Hold/);
    for (const code of ['Enter', 'Tab', 'Escape', 'Space', 'Backspace', 'ArrowLeft', 'PageDown', 'Home']) {
      expect(refusal(`Ctrl+Shift+${code}`, mac), code).toMatch(/text/);
    }
  }
  // Option types characters on the Mac.
  expect(refusal('Alt+KeyN', true)).toMatch(/types/);
  expect(refusal('Alt+Shift+KeyN', true)).toMatch(/types/);
  expect(refusal('Alt+KeyN', false)).toBeNull();
});

test('what the system, the menus and the editor use is refused', () => {
  for (const keys of ['Cmd+KeyC', 'Cmd+KeyV', 'Cmd+KeyQ', 'Cmd+KeyH', 'Cmd+KeyF', 'Cmd+KeyS', 'Cmd+Shift+KeyL', 'Cmd+Minus', 'Cmd+Alt+KeyI', 'F12']) {
    expect(refusal(keys, true), keys).toMatch(/already/);
  }
  for (const keys of ['Ctrl+KeyC', 'Ctrl+KeyV', 'Ctrl+KeyF', 'Ctrl+KeyS', 'Ctrl+Shift+KeyI', 'Ctrl+KeyH', 'Alt+F4', 'F11', 'Ctrl+Digit0']) {
    expect(refusal(keys, false), keys).toMatch(/already/);
  }
  for (const keys of ['Cmd+KeyN', 'Cmd+Shift+KeyN', 'Cmd+Shift+KeyJ', 'Cmd+Digit1', 'Cmd+Ctrl+KeyN', 'F5']) expect(refusal(keys, true), keys).toBeNull();
  for (const keys of ['Ctrl+Shift+KeyN', 'Ctrl+KeyT', 'Ctrl+Alt+KeyN', 'F6']) expect(refusal(keys, false), keys).toBeNull();
});

test('what a terminal sends to its program is told apart', () => {
  for (const keys of ['Ctrl+KeyT', 'Alt+KeyN', 'Ctrl+Alt+KeyN', 'Alt+Shift+KeyN', 'F5', 'Ctrl+Shift+Minus', 'Ctrl+Shift+Digit2']) expect(usedByTerminal(keys), keys).toBe(true);
  for (const keys of ['Cmd+KeyN', 'Cmd+Shift+KeyN', 'Ctrl+Shift+KeyN', 'Ctrl+Shift+BracketLeft', 'Cmd+Ctrl+KeyN', 'Cmd+F5']) expect(usedByTerminal(keys), keys).toBe(false);
});
