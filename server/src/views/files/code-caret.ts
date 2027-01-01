// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of the editor and where the cursor is in it, as positions of the string, followed from the textarea itself.
import type { KeyEvent, TextareaRenderable } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useState, type RefObject } from 'react';
import { writtenBy } from '../../ui/text-keys';
import { docOf } from './editor-doc';

export interface Caret {
  readonly text: string;
  readonly cursor: number;
  /** The last character typed before the cursor; '' when the last change was no key that wrote it. */
  readonly typed: string;
}

/** Keys that come together, as over a slow line, are read together: more than these at once is a paste. */
const MOST_TYPED = 8;

/** The last character of what was put before the cursor, on its line and nothing else changed; '' for any other change. */
export function typedBetween(before: string, after: string, cursor: number): string {
  const length = after.length - before.length;
  const from = cursor - length;
  if (length < 1 || length > MOST_TYPED || from < 0) return '';
  const put = after.slice(from, cursor);
  const alone = after.slice(0, from) === before.slice(0, from) && after.slice(cursor) === before.slice(from);
  return alone && !put.includes('\n') ? put.slice(-1) : '';
}

/** The caret after `was`: the same object when nothing moved. */
export function nextCaret(was: Caret, text: string, cursor: number): Caret {
  if (was.text === text && was.cursor === cursor) return was;
  const typed = was.text === text ? '' : typedBetween(was.text, text, cursor);
  return { text, cursor, typed };
}

export function useCaret(area: RefObject<TextareaRenderable | null>, initial: string): Caret {
  const renderer = useRenderer();
  const [caret, setCaret] = useState<Caret>({ text: initial, cursor: 0, typed: '' });
  useEffect(() => {
    const box = area.current;
    if (!box) return undefined;
    // The character of the last key, until its text is seen: a paste, an undo or a suggestion taken is no typing.
    let pressed: string | null = null;
    const hear = (key: KeyEvent): void => {
      pressed = writtenBy(key);
    };
    // The textarea tells of a change a moment after it, once the keys that came together are all in.
    const look = (): void => {
      const text = box.plainText;
      const cursor = docOf(box).to;
      const key = pressed;
      pressed = null;
      setCaret((was) => {
        const next = nextCaret(was, text, cursor);
        return next === was || next.typed === key ? next : { ...next, typed: '' };
      });
    };
    renderer.keyInput.on('keypress', hear);
    box.editBuffer.on('content-changed', look);
    box.editBuffer.on('cursor-changed', look);
    look();
    return () => {
      renderer.keyInput.off('keypress', hear);
      box.editBuffer.off('content-changed', look);
      box.editBuffer.off('cursor-changed', look);
    };
  }, [area, renderer]);
  return caret;
}
