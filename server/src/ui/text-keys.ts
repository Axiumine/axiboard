// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Keys a text area would take, taken before it: for what a textarea lacks (several cursors, Vim's modes, indentation).
// A view's own keys are useKeys (hooks.ts), which leaves the keys of a text alone.
import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { useRef } from 'react';
import { useShell } from './hooks';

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
