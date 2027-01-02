// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the words of a dictation go in the text: the app hears them, the computer writes them, the page has the cursor.
import type { EditorState } from '@codemirror/state';

/** In place of what is selected, or at the cursor, with a space on each side that needs one; at the end of a text the user has not been in yet. */
export function placeSaid(state: EditorState, said: string, wasIn: boolean): { from: number; to: number; insert: string } {
  const { from, to } = wasIn ? state.selection.main : { from: state.doc.length, to: state.doc.length };
  const before = state.sliceDoc(Math.max(0, from - 1), from);
  const after = state.sliceDoc(to, to + 1);
  return { from, to, insert: `${before && !/[\s([{"'«“‘]/.test(before) ? ' ' : ''}${said}${after && !/[\s.,;:!?)\]}"'»”’]/.test(after) ? ' ' : ''}` };
}
