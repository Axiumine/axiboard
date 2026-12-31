// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A combination of keys, for the shortcuts (commands.ts): how a press is
// written ('Cmd+Shift+KeyN': its modifiers in one order, then the key by its
// `code`), how it is shown, and which ones a shortcut cannot or should not
// take. The main process and the pages read it; nothing here needs either.

/** What is read of a press: a page's KeyboardEvent, or the main process's input made one (untitled-window.ts). */
interface Press {
  key?: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const MODIFIERS = ['Cmd', 'Ctrl', 'Alt', 'Shift'] as const;
const MAC_SIGNS: Readonly<Record<string, string>> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Cmd: '⌘' };
const SIGNS: Readonly<Record<string, string>> = {
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
};
const NAMELESS = /^(Meta|Control|Alt|Shift|OS)(Left|Right)?$|^(CapsLock|Fn|FnLock|NumLock|Unidentified)$/;
const CODE = /^[A-Z][A-Za-z0-9]+$/;

/** The key of a press: the letter it types, where the keyboard's layout has it; any other by its place. */
function codeOf({ key = '', code = '' }: Press): string | null {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  return CODE.test(code) && !NAMELESS.test(code) ? code : null;
}

/** How a press is written, or null for a modifier alone. */
function keysOf(press: Press): string | null {
  const code = codeOf(press);
  if (!code) return null;
  const held = { Cmd: press.metaKey, Ctrl: press.ctrlKey, Alt: press.altKey, Shift: press.shiftKey };
  return [...MODIFIERS.filter((name) => held[name]), code].join('+');
}

function partsOf(keys: string): { held: string[]; code: string } {
  const held = keys.split('+');
  return { code: String(held.pop()), held };
}

/** Whether a saved value is a combination as keysOf writes it. */
function isKeys(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const { held, code } = partsOf(value);
  return CODE.test(code) && !NAMELESS.test(code) && held.join('+') === MODIFIERS.filter((name) => held.includes(name)).join('+');
}

/** '⇧⌘N' on the Mac, 'Ctrl+Shift+N' elsewhere; nothing for no keys. */
function showKeys(keys: string | null, mac: boolean): string {
  if (!keys) return '';
  const { held, code } = partsOf(keys);
  const sign = SIGNS[code] ?? code.replace(/^(Key|Digit)/, '');
  if (mac)
    return (
      ['Ctrl', 'Alt', 'Shift', 'Cmd']
        .filter((name) => held.includes(name))
        .map((name) => MAC_SIGNS[name])
        .join('') + sign
    );
  return [...held.map((name) => (name === 'Cmd' ? 'Win' : name)), sign].join('+');
}

const TEXT_KEYS = new Set(['Enter', 'NumpadEnter', 'Tab', 'Escape', 'Space', 'Backspace', 'Delete', 'Insert', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

// What the system, the app's menu, the editor and the Files tab do with a
// combination (docs/guide.md, Keyboard shortcuts). Mod: Cmd on the Mac, Ctrl elsewhere.
const TAKEN = [
  'KeyA',
  'KeyC',
  'KeyV',
  'KeyX',
  'KeyZ',
  'KeyY',
  'KeyW',
  'KeyF',
  'KeyS',
  'KeyD',
  'KeyL',
  'KeyK',
  'KeyI',
  'KeyU',
  'KeyP',
  'Slash',
  'BracketLeft',
  'BracketRight',
  'Digit0',
  'Minus',
  'Equal',
  'Shift+KeyZ',
  'Shift+KeyL',
  'Shift+KeyO',
  'Shift+KeyM',
  'Shift+KeyF',
  'Shift+KeyH',
  'Shift+KeyE',
  'Shift+KeyR',
  'Shift+Equal',
].map((keys) => `Mod+${keys}`);
const TAKEN_MAC = ['Cmd+KeyQ', 'Cmd+KeyH', 'Cmd+KeyM', 'Cmd+KeyE', 'Cmd+KeyG', 'Cmd+KeyR', 'Cmd+Ctrl+KeyF', 'Ctrl+KeyG', ...['KeyF', 'KeyG', 'KeyH', 'KeyI', 'KeyC', 'KeyW', 'KeyR', 'KeyL', 'KeyP'].map((code) => `Cmd+Alt+${code}`)];
const TAKEN_OTHER = ['Ctrl+KeyH', 'Ctrl+KeyG', 'Ctrl+Shift+KeyI', 'Ctrl+Shift+KeyC', 'Ctrl+Shift+KeyV', 'Alt+F4', 'F11', ...['KeyC', 'KeyW', 'KeyR', 'KeyL', 'KeyP'].map((code) => `Alt+${code}`)];
const TAKEN_KEYS = ['F2', 'F3', 'Shift+F3', 'F8', 'F12', 'Alt+Shift+KeyF', 'Alt+Shift+KeyA', 'Alt+Shift+KeyI'];

function takenKeys(mac: boolean): Set<string> {
  return new Set([...TAKEN.map((keys) => keys.replace('Mod', mac ? 'Cmd' : 'Ctrl')), ...(mac ? TAKEN_MAC : TAKEN_OTHER), ...TAKEN_KEYS]);
}

/** Why a shortcut cannot take these keys, or null when it can. */
function refusal(keys: string, mac: boolean): string | null {
  const { held, code } = partsOf(keys);
  const strong = held.some((name) => name !== 'Shift');
  if (TEXT_KEYS.has(code)) return 'This key writes, moves or edits text.';
  if (takenKeys(mac).has(keys)) return `${showKeys(keys, mac)} already does something in the editor, the menus or the system.`;
  if (!strong && !/^F\d+$/.test(code)) return `Hold ${mac ? '⌘ or ⌃' : 'Ctrl or Alt'} with a key.`;
  if (mac && !held.includes('Cmd') && !held.includes('Ctrl') && held.includes('Alt')) return 'On the Mac, ⌥ with a key types a character.';
  return null;
}

// What xterm sends for Ctrl+Shift: Ctrl+@ and Ctrl+_ only.
const SENT_WITH_SHIFT = new Set(['Digit2', 'Minus']);

/** Whether a program in a terminal would get these keys: a shortcut that takes them takes them from Claude Code, Codex, OpenCode and the shell. */
function usedByTerminal(keys: string): boolean {
  const { held, code } = partsOf(keys);
  if (held.includes('Cmd')) return false;
  return held.includes('Alt') || !held.includes('Ctrl') || !held.includes('Shift') || SENT_WITH_SHIFT.has(code);
}

export type { Press };

export { keysOf, isKeys, showKeys, refusal, usedByTerminal };
