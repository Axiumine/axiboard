// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A place in a file, and going there: in the editor when it is its own file,
// else through the editor's host (EditorHooks). With the short message an
// editor shows when there is nowhere to go.
import { EditorView, showDialog } from '@codemirror/view';
import { editorContext } from './prefs';
import { optionalApi } from '../state/optional-api';
import type { Optional } from '../../common/maybe';

/** A place to go to: a file and a 0-based line, with what a list says of it (`text`: its line). */
type Place = { file: string; line: number; character?: number } & Optional<{ name: string; label: string; text: string }>;

/** A short message at the top of the editor, gone after a few seconds. */
function flash(view: EditorView, message: string) {
  const { close } = showDialog(view, { label: message, top: true, class: 'cm-ax-flash' });
  setTimeout(() => {
    try {
      view.dispatch({ effects: close });
    } catch {
      /* the editor went meanwhile */
    }
  }, 3500);
}

/** Open a place: in this editor when it is its file, else through the host. */
async function openPlace(view: EditorView, place: Place): Promise<void> {
  const context = view.state.facet(editorContext);
  const hooks = context.hooks || {};
  if (hooks.remember) hooks.remember();
  if (place.file === context.file) {
    const doc = view.state.doc;
    const line = doc.line(Math.min(doc.lines, Math.max(1, place.line + 1)));
    const pos = Math.min(line.to, line.from + (place.character || 0));
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }), userEvent: 'select.definition' });
    view.focus();
    return;
  }
  if (hooks.openLocation) await hooks.openLocation(place.file, { line: place.line + 1, column: (place.character || 0) + 1 });
  else void optionalApi()?.openFileWindow?.(place.file);
}

/** Whether `place` is the name at the cursor itself. A place without a column counts by its line. */
function isAtCursor(view: EditorView, place: Place): boolean {
  if (place.file !== view.state.facet(editorContext).file) return false;
  const { head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);
  if (place.line !== line.number - 1) return false;
  const word = view.state.wordAt(head);
  if (!word || place.character === undefined) return !!word;
  const at = line.from + place.character;
  return word.from <= at && at <= word.to;
}

export { flash, openPlace, isAtCursor };
export type { Place };
