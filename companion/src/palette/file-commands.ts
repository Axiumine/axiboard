// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { command, type PaletteCommand } from './command';

const LABELS = { definition: 'Go to definition', usages: 'Find usages', rename: 'Rename symbol…', symbols: 'Go to symbol in file…', line: 'Go to line…', find: 'Find in file', edit: 'Edit', save: 'Save', undo: 'Undo', redo: 'Redo', newFile: 'New file…', newFolder: 'New folder…', search: 'Search in files' };

/** What the palette offers of the editor and the files: the ones that mean something now, the open file named. */
export function fileCommands(name: string | null, actions: Partial<Record<keyof typeof LABELS, () => void>>): PaletteCommand[] {
  return (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((key) => {
    const run = actions[key];
    return run ? [command(`editor:${key}`, name ? `${LABELS[key]}: ${name}` : LABELS[key], name ? 'Editor' : 'Files', run)] : [];
  });
}
