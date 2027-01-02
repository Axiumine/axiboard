// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of a text. Every text area and input of the program is drawn by the two elements below, which take the place of
// OpenTUI's own: whoever draws <textarea> or <input> imports this file. Home, End and undo are then the desktop's.
// useTextKeys is for keys a view takes before them: for what a textarea lacks (several cursors, Vim's modes,
// indentation). A view's own keys are useKeys (hooks.ts), which leaves the keys of a text alone.
import { InputRenderable, TextareaRenderable, type KeyEvent } from '@opentui/core';
import { extend, useKeyboard } from '@opentui/react';
import { useRef } from 'react';
import { keyName, useShell } from './hooks';
import { edgeOf, keptCursor } from './text-cursor';
import { wholeStep, writeOver } from './text-history';

/** While `active`, `take` is asked about each key; one it answers true for does not reach the text area. */
export function useTextKeys(active: boolean, take: (key: KeyEvent) => boolean): void {
  const { keysFree } = useShell();
  const latest = useRef(take);
  latest.current = take;
  useKeyboard((key) => {
    if (active && keysFree && !key.defaultPrevented && latest.current(key)) key.preventDefault();
  });
}

/** The character a key writes, as it came; null for a key that writes none. */
export function writtenBy(key: Pick<KeyEvent, 'name' | 'ctrl' | 'meta' | 'sequence'>): string | null {
  if (key.ctrl || key.meta) return null;
  if (key.name === 'space') return ' ';
  const [first, second] = key.sequence;
  return first !== undefined && second === undefined && first >= ' ' && first !== '\u007F' ? first : null;
}

/**
 * A terminal with no extended keys sends one byte for Ctrl+-, Ctrl+_ and Ctrl+/, read as ctrl+_: it undoes, as in a
 * shell. Such a terminal sends Ctrl+Shift+Z as Ctrl+Z too, so Ctrl+Y redoes everywhere.
 */
const UNDO: ReadonlySet<string> = new Set(['ctrl+z', 'ctrl+_']);
const REDO: ReadonlySet<string> = new Set(['ctrl+y', 'ctrl+shift+z']);

/** Starts or goes on with the selection, before the caret moves and after: the text area's own, which only it may call. */
type Selecting = (shift: boolean, before: boolean) => void;

interface Keyed {
  readonly area: TextareaRenderable;
  readonly selecting: Selecting;
  /** A field of many lines, whose Home stops at the first character that is not a space. */
  readonly smart: boolean;
}

/** Home and End go to the ends of the line, with Ctrl to those of the text, and with Shift they select. */
function moved({ area, selecting, smart }: Keyed, key: KeyEvent): boolean {
  if (key.meta || (key.name !== 'home' && key.name !== 'end')) return false;
  const at = area.editBuffer.cellOffsetToStringIndex(area.cursorOffset);
  const to = edgeOf(area.plainText, at, { end: key.name === 'end', whole: key.ctrl, smart });
  selecting(key.shift, true);
  area.editBuffer.setCursorByOffset(area.editBuffer.stringIndexToCellOffset(to));
  selecting(key.shift, false);
  area.requestRender();
  return true;
}

function edited(on: Keyed, key: KeyEvent): boolean {
  const pressed = keyName({ name: key.name.toLowerCase(), ctrl: key.ctrl, meta: key.meta, shift: key.shift });
  if (UNDO.has(pressed)) return on.area.undo();
  if (REDO.has(pressed)) return on.area.redo();
  return moved(on, key);
}

const caretOf = (area: TextareaRenderable): number => area.editBuffer.cellOffsetToStringIndex(area.cursorOffset);

const putCaret = (area: TextareaRenderable, at: number): void => area.editBuffer.setCursorByOffset(area.editBuffer.stringIndexToCellOffset(at));

/** Puts a text made elsewhere in a field, the caret at the same place of it. */
export function showText(area: TextareaRenderable, text: string): void {
  const was = area.plainText;
  const at = caretOf(area);
  area.setText(text);
  putCaret(area, keptCursor(was, area.plainText, at));
}

class TextArea extends TextareaRenderable {
  override handleKeyPress(key: KeyEvent): boolean {
    const selecting: Selecting = (shift, before) => this.updateSelectionForMovement(shift, before);
    return edited({ area: this, selecting, smart: true }, key) || super.handleKeyPress(key);
  }

  override insertText(text: string): void {
    writeOver(this, () => super.insertText(text));
  }

  override undo(): boolean {
    return wholeStep(this, 'after', () => super.undo());
  }

  override redo(): boolean {
    return wholeStep(this, 'before', () => super.redo());
  }
}

class TextInput extends InputRenderable {
  override handleKeyPress(key: KeyEvent): boolean {
    const selecting: Selecting = (shift, before) => this.updateSelectionForMovement(shift, before);
    return edited({ area: this, selecting, smart: false }, key) || super.handleKeyPress(key);
  }

  override insertText(text: string): void {
    writeOver(this, () => super.insertText(text));
  }

  override undo(): boolean {
    return wholeStep(this, 'after', () => super.undo());
  }

  override redo(): boolean {
    return wholeStep(this, 'before', () => super.redo());
  }

  override get value(): string {
    return super.value;
  }

  // OpenTUI puts the caret at the end of a value the view gives: it stays where it was.
  override set value(next: string) {
    const was = this.plainText;
    const at = caretOf(this);
    super.value = next;
    if (this.plainText !== was) putCaret(this, keptCursor(was, this.plainText, at));
  }
}

extend({ textarea: TextArea, input: TextInput });
