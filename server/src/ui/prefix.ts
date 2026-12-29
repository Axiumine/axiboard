// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prefix key: the one key a session's terminal does not get, and the key after it is for the shell.
import type { KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef, useState } from 'react';
import { keyName } from './hooks';
import type { Hint } from './key-store';

export const DEFAULT_PREFIX = 'ctrl+]';

/** Keys a terminal sends as another one: enter, tab, a new line, backspace, escape and the start of an escape sequence. */
const TAKEN: ReadonlySet<string> = new Set(['ctrl+m', 'ctrl+i', 'ctrl+j', 'ctrl+h', 'ctrl+[', 'alt+[']);

/** What a text names as a prefix, as the keys are read (keyName): a key held with ctrl or alt; null for any other. */
export function asPrefix(text: string): string | null {
  const key = text.trim().toLowerCase();
  return /^(ctrl|alt)\+\S$/.test(key) && !TAKEN.has(key) ? key : null;
}

export interface ShellActions {
  readonly palette: () => void;
  readonly focus: () => void;
  readonly tab: (by: number) => void;
  /** The tab at a place, from 0. */
  readonly tabAt: (at: number) => void;
  readonly zoom: () => void;
  readonly back: () => void;
  readonly quit: () => void;
}

export const PREFIX_HINTS: readonly Hint[] = [
  { keys: 'space', label: 'palette' },
  { keys: 'f', label: 'side bar' },
  { keys: 'n/p', label: 'tab' },
  { keys: '1-9', label: 'go to tab' },
  { keys: 'z', label: 'zoom' },
  { keys: 'b', label: 'back' },
  { keys: 'q', label: 'quit' },
  { keys: 'esc', label: 'cancel' },
];

/** What the key after the prefix does; a key that is none of them does nothing. */
export function runAfterPrefix(key: string, prefixKey: string, actions: ShellActions): void {
  const run: Record<string, () => void> = {
    [prefixKey]: actions.palette,
    space: actions.palette,
    return: actions.palette,
    f: actions.focus,
    tab: actions.focus,
    n: () => actions.tab(1),
    right: () => actions.tab(1),
    p: () => actions.tab(-1),
    left: () => actions.tab(-1),
    z: actions.zoom,
    b: actions.back,
    q: actions.quit,
  };
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one digit, with nothing repeated
  if (/^[1-9]$/.test(key)) actions.tabAt(Number(key) - 1);
  else run[key]?.();
}

/**
 * Hears the prefix before anything else does, and then the next key, which no view or terminal gets.
 * Answers whether it waits for that key.
 */
export function usePrefix(prefixKey: string, enabled: boolean, actions: ShellActions): boolean {
  const renderer = useRenderer();
  const [waiting, setWaiting] = useState(false);
  const latest = useRef({ prefixKey, enabled, actions, waiting: false });
  latest.current = { ...latest.current, prefixKey, enabled, actions };
  useEffect(() => {
    const take = (event: KeyEvent): void => {
      const now = latest.current;
      const pressed = keyName(event);
      if (!now.enabled || (!now.waiting && pressed !== now.prefixKey)) return;
      event.preventDefault();
      event.stopPropagation();
      const after = now.waiting;
      now.waiting = !after;
      setWaiting(!after);
      if (after) runAfterPrefix(pressed, now.prefixKey, now.actions);
    };
    renderer.keyInput.prependListener('keypress', take);
    return () => {
      renderer.keyInput.off('keypress', take);
    };
  }, [renderer]);
  return waiting;
}
