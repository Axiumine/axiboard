// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { command, type KeyPair, type PaletteCommand } from './command';

const LABELS = {
  definition: 'Go to definition',
  usages: 'Find usages',
  implementations: 'Go to implementation',
  type: 'Go to type declaration',
  supers: 'Go to what it implements',
  rename: 'Rename symbol…',
  symbols: 'Go to symbol in file…',
  line: 'Go to line…',
  problems: 'Show problems',
  format: 'Format document',
  find: 'Find in file',
  edit: 'Edit',
  save: 'Save',
  undo: 'Undo',
  redo: 'Redo',
  goTo: 'Go to file…',
  newFile: 'New file…',
  newFolder: 'New folder…',
  search: 'Search in files',
};

/** The editor's keys (scripts/editor-page). */
const KEYS: Partial<Record<keyof typeof LABELS, KeyPair>> = {
  definition: ['F12', 'F12'],
  usages: ['⇧F12', 'Shift+F12'],
  implementations: ['⌘F12', 'Ctrl+F12'],
  rename: ['F2', 'F2'],
  format: ['⇧⌥F', 'Shift+Alt+F'],
  symbols: ['⇧⌘O', 'Ctrl+Shift+O'],
  line: ['⌃G', 'Ctrl+G'],
  goTo: ['⌘P', 'Ctrl+P'],
  find: ['⌘F', 'Ctrl+F'],
  undo: ['⌘Z', 'Ctrl+Z'],
  redo: ['⇧⌘Z', 'Ctrl+Y'],
};

/** What the palette offers of the editor and the files: the ones that mean something now, the open file named. */
export function fileCommands(name: string | null, actions: Partial<Record<keyof typeof LABELS, () => void>>): PaletteCommand[] {
  return (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((key) => {
    const run = actions[key];
    return run ? [command(`editor:${key}`, name ? `${LABELS[key]}: ${name}` : LABELS[key], name ? 'Editor' : 'Files', run, KEYS[key])] : [];
  });
}
