// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a key does in the grid, as in a spreadsheet.

export type GridAction = { do: 'move'; rows: number; columns: number } | { do: 'edit'; typed?: string } | { do: 'clear' | 'toggle' | 'open' | 'undo' | 'redo' };

interface Key {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

const MOVES: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-20, 0], PageDown: [20, 0], Home: [0, -1000], End: [0, 1000] };
const ACTIONS: Readonly<Record<string, GridAction>> = { Enter: { do: 'edit' }, F2: { do: 'edit' }, Delete: { do: 'clear' }, Backspace: { do: 'clear' } };

function chord({ key, shiftKey }: Key): GridAction | null {
  if (key === 'Enter') return { do: 'open' };
  if (key.toLowerCase() === 'z') return { do: shiftKey ? 'redo' : 'undo' };
  return key.toLowerCase() === 'y' ? { do: 'redo' } : null;
}

/** A key of its own: an arrow, a named action, or a letter that begins writing. */
function plain({ key, shiftKey }: Key): GridAction | null {
  const move = MOVES[key];
  if (move) return { do: 'move', rows: move[0], columns: move[1] };
  if (key === 'Tab') return { do: 'move', rows: 0, columns: shiftKey ? -1 : 1 };
  return ACTIONS[key] ?? (key.length === 1 ? { do: 'edit', typed: key } : null);
}

export function gridAction(event: Key, type: string): GridAction | null {
  if (event.metaKey || event.ctrlKey) return chord(event);
  if (event.altKey) return null;
  const isTick = type === 'checkbox' && (event.key === ' ' || event.key === 'Enter');
  return isTick ? { do: 'toggle' } : plain(event);
}
