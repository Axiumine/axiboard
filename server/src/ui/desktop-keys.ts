// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's shortcuts (Settings › Shortcuts, kept by the computer) as a terminal hears them. One with Ctrl, Alt or
// an F key runs here too, on its own and inside a session, where the terminal sends it: most send no Ctrl+Shift.
import { isCommandId, keysFor, readChanges, type ShortcutChanges } from '@axiboard/shared/agents-actions-commands';
import { sameAs } from './commands';
import { useLoaded } from './hooks';
import type { Command } from './palette-model';

/** The codes of a desktop shortcut that a terminal names another way, but for letters, digits and F keys. */
const NAMED: readonly (readonly [string, string])[] = [
  ['BracketLeft', '['],
  ['BracketRight', ']'],
  ['Minus', '-'],
  ['Equal', '='],
  ['Comma', ','],
  ['Period', '.'],
  ['Slash', '/'],
  ['Backslash', '\\'],
  ['Semicolon', ';'],
  ['Quote', "'"],
  ['Backquote', '`'],
  ['Enter', 'return'],
  ['Tab', 'tab'],
  ['Escape', 'escape'],
  ['Space', 'space'],
  ['Backspace', 'backspace'],
  ['Delete', 'delete'],
  ['Insert', 'insert'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['Home', 'home'],
  ['End', 'end'],
  ['PageUp', 'pageup'],
  ['PageDown', 'pagedown'],
];

const NAME_OF: ReadonlyMap<string, string> = new Map(NAMED);
const CODE_OF: ReadonlyMap<string, string> = new Map(NAMED.map(([code, name]) => [name, code] as const));

const LETTER_OR_DIGIT = /^(?:Key([A-Z])|Digit(\d)|(F\d{1,2}))$/;

function nameOf(code: string): string | null {
  const found = LETTER_OR_DIGIT.exec(code);
  if (!found) return NAME_OF.get(code) ?? null;
  return found.slice(1).join('').toLowerCase();
}

/** The desktop's modifiers a terminal sends, in the order both write them. */
const HELD: readonly (readonly [string, string])[] = [
  ['Ctrl', 'ctrl'],
  ['Alt', 'alt'],
  ['Shift', 'shift'],
];

/** A desktop shortcut as the terminal names a pressed key; null for one no terminal sends. */
export function terminalKeyOf(keys: string | null): string | null {
  const parts = (keys ?? '').split('+');
  const name = nameOf(String(parts.pop()));
  if (name === null || parts.includes('Cmd')) return null;
  const key = [...HELD.filter(([held]) => parts.includes(held)).map(([, held]) => held), name].join('+');
  return sameAs(key) === null ? key : null;
}

function codeOf(name: string): string | null {
  if (/^[a-z]$/.test(name)) return `Key${name.toUpperCase()}`;
  if (/^\d$/.test(name)) return `Digit${name}`;
  if (/^f\d{1,2}$/.test(name)) return name.toUpperCase();
  return CODE_OF.get(name) ?? null;
}

/** A pressed key as the desktop writes a shortcut; null for one it has no name for. */
export function desktopKeysOf(pressed: string): string | null {
  const parts = pressed.split('+');
  const code = codeOf(String(parts.pop()));
  if (code === null) return null;
  return [...HELD.filter(([, held]) => parts.includes(held)).map(([held]) => held), code].join('+');
}

/** What the user changed of the desktop's keys, as the computer keeps it, now and as it changes. */
export function useDesktopShortcuts(): ShortcutChanges {
  const read = useLoaded('desktop-shortcuts', async (link) => readChanges(await link.computer('get-shortcuts')), ['shortcuts-changed']);
  return read.data ?? {};
}

/** The command offered whose desktop key was pressed. */
export function commandOnKey(pressed: string, changes: ShortcutChanges, offered: readonly Command[]): Command | undefined {
  return offered.find(({ id }) => isCommandId(id) && terminalKeyOf(keysFor(id, changes, false)) === pressed);
}
