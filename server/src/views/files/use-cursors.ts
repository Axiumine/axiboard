// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several cursors in the textarea (editor-cursors.ts): while there are, what is typed goes to each of them. Escape goes
// back to one, and so does anything else that moves or changes the text.
import type { KeyEvent, SyntaxStyle, TextareaRenderable } from '@opentui/core';
import { useCallback, useRef, useState, type RefObject } from 'react';
import { useSyntaxStyle } from '../../ui/syntax';
import { useTextKeys, writtenBy } from '../../ui/text-keys';
import { eraseAll, moveAll, typeAll, type Many, type Range } from './editor-cursors';
import { applyDoc, textIn, withBox } from './editor-doc';
import { painterOf } from './editor-highlight';

export interface Cursors {
  readonly ranges: readonly Range[];
  /** How many there are, while there are several; 0 with the textarea's own alone. */
  readonly count: number;
  readonly set: (ranges: readonly Range[]) => void;
  /** Paints them over the colours of the text. */
  readonly paint: (area: TextareaRenderable) => void;
}

const NONE: Many = { text: '', ranges: [] };

const MOVES = ['left', 'right', 'home', 'end'] as const;

/** What a key does at every cursor, or null for a key that does nothing there. */
function changed(many: Many, key: KeyEvent): Many | null {
  const written = writtenBy(key);
  if (written !== null) return typeAll(many, written);
  if (key.name === 'return') return typeAll(many, '\n');
  if (key.name === 'backspace') return eraseAll(many, -1);
  if (key.name === 'delete') return eraseAll(many, 1);
  const move = MOVES.find((name) => name === key.name);
  return move ? moveAll(many, move) : null;
}

/** The textarea's own cursor, and selection, on the last of them. */
function follow(area: TextareaRenderable, { text, ranges }: Many): void {
  for (const range of ranges.slice(-1)) applyDoc(area, { text, from: range.from, to: range.to });
}

function painter({ text, ranges }: Many, style: SyntaxStyle): (area: TextareaRenderable) => void {
  return (area) => {
    const id = style.getStyleId('cursor');
    // Written on since: the positions are of another text.
    if (id === null || area.plainText !== text) return;
    const paint = painterOf(area);
    for (const { from, to } of ranges) paint([from, Math.max(to, from + 1), 'cursor'], id);
  };
}

export function useCursors(area: RefObject<TextareaRenderable | null>, live: boolean): Cursors {
  const style = useSyntaxStyle();
  const [many, setMany] = useState<Many>(NONE);
  // Keys can come faster than the screen is drawn: they work on this.
  const now = useRef(many);
  const keep = (next: Many): void => {
    now.current = next;
    setMany(next);
  };
  const set = (ranges: readonly Range[]): void => {
    const next = { text: textIn(area.current), ranges };
    withBox(area.current, (box) => follow(box, next));
    keep(ranges.length > 1 ? next : NONE);
  };
  const write = (next: Many): boolean => {
    withBox(area.current, (box) => follow(box, next));
    keep(next);
    return true;
  };
  useTextKeys(live && many.ranges.length > 1, (key) => {
    if (key.name === 'escape') {
      keep(NONE);
      return true;
    }
    // Ctrl+Home and Ctrl+End leave for an end of the file, with one cursor.
    if (key.ctrl && (key.name === 'home' || key.name === 'end')) keep(NONE);
    // A command's key: the cursors stay for it.
    if (key.ctrl || key.meta) return false;
    const next = textIn(area.current) === now.current.text ? changed(now.current, key) : null;
    if (next) return write(next);
    keep(NONE);
    return false;
  });
  const paint = useCallback((box: TextareaRenderable) => painter(many, style)(box), [many, style]);
  const count = many.ranges.length > 1 ? many.ranges.length : 0;
  return { ranges: many.ranges, count, set, paint };
}
