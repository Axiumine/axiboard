// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A combination of keys chosen from lists, where there is no keyboard to press: written as a press of them would be.
import { isKeys, keysOf, showKeys } from '@axiboard/shared/agents-actions-keys';

export type Modifier = 'Cmd' | 'Ctrl' | 'Alt' | 'Shift';

const ON_MAC: readonly { key: Modifier; label: string }[] = [
  { key: 'Cmd', label: '⌘ Command' },
  { key: 'Ctrl', label: '⌃ Control' },
  { key: 'Alt', label: '⌥ Option' },
  { key: 'Shift', label: '⇧ Shift' },
];
const ELSEWHERE: readonly { key: Modifier; label: string }[] = [
  { key: 'Ctrl', label: 'Ctrl' },
  { key: 'Alt', label: 'Alt' },
  { key: 'Shift', label: 'Shift' },
  { key: 'Cmd', label: 'Win' },
];

export const modifiersOn = (isMac: boolean) => (isMac ? ON_MAC : ELSEWHERE);

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `Key${letter}`);
const DIGITS = [...'1234567890'].map((digit) => `Digit${digit}`);
const FUNCTIONS = Array.from({ length: 12 }, (_, at) => `F${at + 1}`);
const SIGNS = ['Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Backslash', 'Backquote', 'Minus', 'Equal'];

/** The keys to choose from: those that write, move or edit text are no shortcut. */
export const KEYS: readonly { key: string; label: string }[] = [...LETTERS, ...DIGITS, ...FUNCTIONS, ...SIGNS].map((code) => ({ key: code, label: showKeys(code, false) }));

/** The combination, or '' while no key is chosen. */
export function keysFrom(held: ReadonlySet<Modifier>, code: string): string {
  return keysOf({ code, metaKey: held.has('Cmd'), ctrlKey: held.has('Ctrl'), altKey: held.has('Alt'), shiftKey: held.has('Shift') }) ?? '';
}

/** What a combination is made of, to change it from where it is. */
export function partsOf(keys: string): { held: ReadonlySet<Modifier>; code: string } {
  if (!isKeys(keys)) return { held: new Set(), code: '' };
  const held = keys.split('+');
  const code = String(held.pop());
  return { held: new Set(held as Modifier[]), code };
}
