// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prefix key: the one key a session's terminal does not get, and the key after it is for the shell.
import type { KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef, useState } from 'react';
import { holderOf, keyOf, sameAs, SHORTCUTS, type Shortcuts } from './commands';
import { keyName } from './hooks';
import { keyLabel } from './key-store';
import type { Command } from './palette-model';
import { preference, usePreference } from './preferences';

export const DEFAULT_PREFIX = 'ctrl+]';

/** What a text names as a prefix, as the keys are read (keyName): a key held with ctrl or alt; null for any other. */
export function asPrefix(text: string): string | null {
  const key = text.trim().toLowerCase();
  return /^(ctrl|alt)\+\S$/.test(key) && sameAs(key) === null ? key : null;
}

export const PREFIX = preference<string>('prefix', DEFAULT_PREFIX, (stored) => (typeof stored === 'string' ? (asPrefix(stored) ?? undefined) : undefined));

/** How a command is run from anywhere, a session's terminal too: its keys after the prefix, else the palette's. */
export function useKeysOf(id: string): string {
  const [prefix] = usePreference(PREFIX);
  const [shortcuts] = usePreference(SHORTCUTS);
  const key = keyOf(id, shortcuts);
  return `${keyLabel(prefix)} ${key === null ? 'space' : keyLabel(key)}`;
}

export interface AfterPrefix {
  /** The commands offered now: the first one with the id of the key runs. */
  readonly commands: readonly Command[];
  readonly shortcuts: Shortcuts;
  /** The tab at a place, from 0. */
  readonly tabAt: (at: number) => void;
}

/** What the key after the prefix does: a tab by its place, else the command on that key; any other does nothing. */
export function runAfterPrefix(key: string, prefixKey: string, { commands, shortcuts, tabAt }: AfterPrefix): void {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one digit, with nothing repeated
  if (/^[1-9]$/.test(key)) {
    tabAt(Number(key) - 1);
    return;
  }
  const id = key === prefixKey ? 'command-palette' : holderOf(key, shortcuts);
  commands.find((command) => command.id === id)?.run();
}

/**
 * Hears the prefix before anything else does, and then the next key, which no view or terminal gets.
 * Answers whether it waits for that key.
 */
export function usePrefix(prefixKey: string, enabled: boolean, run: (pressed: string) => void): boolean {
  const renderer = useRenderer();
  const [waiting, setWaiting] = useState(false);
  const latest = useRef({ prefixKey, enabled, run, waiting: false });
  latest.current = { ...latest.current, prefixKey, enabled, run };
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
      if (after) now.run(pressed);
    };
    renderer.keyInput.prependListener('keypress', take);
    return () => {
      renderer.keyInput.off('keypress', take);
    };
  }, [renderer]);
  return waiting;
}
