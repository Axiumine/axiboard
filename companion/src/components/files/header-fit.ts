// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which buttons of an open file's header have room beside its name. The others go into the "more" menu (FileMenu).

export type FileButtonKey = 'cancel' | 'find' | 'size' | 'raw' | 'undo' | 'redo' | 'ask' | 'who' | 'share' | 'window' | 'tools' | 'edit' | 'save';

// A header button, and the gap between two.
const BUTTON = 36;
const GAP = 8;

/** How wide each is (Cancel and Save are words, A− and A+ go together). */
const WIDTHS: Record<FileButtonKey, number> = { cancel: 56, find: BUTTON, size: 76, raw: BUTTON, undo: BUTTON, redo: BUTTON, ask: BUTTON, who: BUTTON, share: BUTTON, window: BUTTON, tools: BUTTON, edit: BUTTON, save: 44 };

/** Which goes into the menu first as the room goes: the highest. A 0 never does. */
const RANKS: Record<FileButtonKey, number> = { cancel: 0, edit: 0, save: 0, raw: 1, undo: 1, redo: 2, find: 3, share: 4, ask: 5, who: 6, window: 7, size: 8, tools: 9 };

// What the name must keep. While editing less: the file is known by then, and Undo stays.
const NAME = 140;
const NAME_EDITING = 80;
// Beside the name and the buttons: the back button and the edge in a screen's header, the padding in the bar of a pane.
const HEADER_SIDES = 88;
const BAR_SIDES = 36;
// The row of words has a padding of its own.
const EDITING_PADDING = 16;

/** What a header `width` points wide leaves its buttons. */
export function buttonsRoom(width: number, { isInline, isEditing }: { isInline: boolean; isEditing: boolean }): number {
  return width - (isInline ? BAR_SIDES : HEADER_SIDES) - (isEditing ? NAME_EDITING + EDITING_PADDING : NAME);
}

type Shown = { isEditing: boolean; canFind: boolean; isText: boolean; hasPreview: boolean; hasPath: boolean; canShare: boolean; canPopOut?: boolean };

/** The buttons an open file has, in the order they show. */
export function headerKeys({ isEditing, canFind, isText, hasPreview, hasPath, canShare, canPopOut = false }: Shown): FileButtonKey[] {
  const all: [FileButtonKey, boolean][] = isEditing
    ? [
        ['cancel', true],
        ['find', canFind],
        ['size', true],
        ['undo', true],
        ['redo', true],
        ['tools', true],
        ['save', true],
      ]
    : [
        ['find', canFind],
        ['size', isText],
        ['raw', hasPreview],
        ['ask', hasPath && canFind],
        ['who', hasPath],
        ['share', canShare],
        ['window', canPopOut],
        ['tools', canFind],
        ['edit', isText],
      ];
  return all.filter(([, is]) => is).map(([key]) => key);
}

const taken = (keys: readonly FileButtonKey[]) => keys.reduce((sum, key) => sum + WIDTHS[key] + GAP, 0);

/** Of `keys` those with no room in `room` points, in their order: none while all fit, else the "more" button needs room too. */
export function overflowing(keys: readonly FileButtonKey[], room: number): FileButtonKey[] {
  if (taken(keys) - GAP <= room) return [];
  let left = room - BUTTON - taken(keys.filter((key) => !RANKS[key]));
  const gone = new Set<FileButtonKey>();
  for (const key of keys.filter((each) => RANKS[each]).sort((a, b) => RANKS[a] - RANKS[b])) {
    left -= WIDTHS[key] + GAP;
    if (left < 0) gone.add(key);
  }
  return keys.filter((key) => gone.has(key));
}
