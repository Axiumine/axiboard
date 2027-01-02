// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The names of the file the app can be asked about: a long press on one (a right click or Cmd/Ctrl+click with a
// mouse), the desktop's keys on a keyboard, and the place of the cursor for the palette. The app asks the
// computer and shows the answer (src/components/files/code).

import { EditorView, ViewPlugin, keymap } from '@codemirror/view';
import { EditorSelection, Prec } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import type { ViewUpdate } from '@codemirror/view';

/** A name in the file: its line and its character from 0, as a language server counts them. */
export interface SymbolAt {
  word: string;
  line: number;
  character: number;
}

export type CodeAction = 'menu' | 'definition' | 'usages' | 'implementations' | 'type' | 'supers' | 'rename' | 'symbols' | 'line';

type Post = (message: Record<string, unknown>) => void;

/** A press held this long is a long press; it must not move further than SLOP pixels. */
const HOLD_MS = 500;
const SLOP = 10;

/** The last place pressed: a read-only editor keeps no cursor there. */
let pressed: number | null = null;

/** The name at a position of the document, or null where there is none. */
export function symbolAt(view: EditorView, pos: number): SymbolAt | null {
  const range = view.state.wordAt(pos);
  if (!range) return null;
  const word = view.state.sliceDoc(range.from, range.to);
  const line = view.state.doc.lineAt(range.from);
  return /[\p{L}_$]/u.test(word) ? { word, line: line.number - 1, character: range.from - line.from } : null;
}

/** The name the palette and the keys act on: at the cursor while editing, else where the file was last pressed. */
export function currentSymbol(view: EditorView): SymbolAt | null {
  const pos = view.state.readOnly ? pressed : view.state.selection.main.head;
  return pos === null || pos > view.state.doc.length ? null : symbolAt(view, pos);
}

/** Posts the name under the pointer; false where there is none. */
function postAt(view: EditorView, post: Post, event: { clientX: number; clientY: number }, action: CodeAction): boolean {
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  const at = pos === null ? null : symbolAt(view, pos);
  if (at) post({ type: 'code', action, at });
  return !!at;
}

/** The long press of a finger. */
function holding(post: Post) {
  return ViewPlugin.fromClass(
    class {
      declare timer: ReturnType<typeof setTimeout> | undefined;
      declare from: { x: number; y: number };
      declare off: () => void;

      constructor(view: EditorView) {
        const stop = () => clearTimeout(this.timer);
        const down = (event: PointerEvent) => {
          stop();
          pressed = view.posAtCoords({ x: event.clientX, y: event.clientY });
          this.from = { x: event.clientX, y: event.clientY };
          // While editing, a long press selects, as in any text field.
          if (event.pointerType === 'mouse' || !view.state.readOnly) return;
          this.timer = setTimeout(() => postAt(view, post, event, 'menu'), HOLD_MS);
        };
        const move = (event: PointerEvent) => {
          if (Math.hypot(event.clientX - this.from?.x, event.clientY - this.from?.y) > SLOP) stop();
        };
        const events: [string, EventListener][] = [
          ['pointerdown', down as EventListener],
          ['pointermove', move as EventListener],
          ['pointerup', stop],
          ['pointercancel', stop],
          ['scroll', stop],
        ];
        for (const [name, listener] of events) view.scrollDOM.addEventListener(name, listener, true);
        this.off = () => {
          stop();
          for (const [name, listener] of events) view.scrollDOM.removeEventListener(name, listener, true);
        };
      }

      update(update: ViewUpdate) {
        if (update.docChanged) pressed = null;
      }

      destroy() {
        this.off();
      }
    },
  );
}

const fine = () => window.matchMedia?.('(pointer: fine)').matches ?? false;

/** The right click and Cmd/Ctrl+click of a mouse, and the desktop's keys. */
export function codeExtension(post: Post): Extension {
  const key = (name: string, action: CodeAction) => ({
    key: name,
    preventDefault: true,
    run: (view: EditorView) => {
      post({ type: 'code', action, at: currentSymbol(view) });
      return true;
    },
  });
  return [
    holding(post),
    // A text that cannot be edited takes the focus too, or a click and then F12 would reach nothing.
    EditorView.contentAttributes.of({ tabindex: '0' }),
    Prec.high(keymap.of([key('F12', 'definition'), key('Shift-F12', 'usages'), key('Mod-F12', 'implementations'), key('F2', 'rename'), key('Mod-Shift-o', 'symbols'), key('Ctrl-g', 'line')])),
    EditorView.domEventHandlers({
      contextmenu: (event, view) => {
        if (!fine() || !postAt(view, post, event, 'menu')) return false;
        event.preventDefault();
        return true;
      },
      mousedown: (event, view) => {
        if (!fine() || !(event.metaKey || event.ctrlKey) || event.button !== 0 || !postAt(view, post, event, 'definition')) return false;
        event.preventDefault();
        return true;
      },
    }),
  ];
}

/** The cursor at a place (both from 0), scrolled into view. */
export function goTo(view: EditorView, line: number, character = 0): void {
  if (!Number.isInteger(line) || line < 0) return;
  const at = view.state.doc.line(Math.min(line + 1, view.state.doc.lines));
  const pos = Math.min(at.from + Math.max(0, character), at.to);
  pressed = pos;
  view.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
}
