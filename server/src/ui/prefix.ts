// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prefix key: the one key a session's terminal does not get, and the key after it is for the shell.
import type { KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useContext, useEffect, useRef, useState } from 'react';
import { holderOf, keyOf, sameAs, SHORTCUTS, type Shortcuts } from './commands';
import { keyName, useShell } from './hooks';
import { useHost } from './host';
import { keyLabel } from './key-store';
import type { Command } from './palette-model';
import { preference, PreferencesContext, usePreference } from './preferences';
import { useTyped, type Typed } from './prepared';

export const DEFAULT_PREFIX = 'ctrl+]';

/** What the programs of a terminal need a key for: as the prefix it would never reach them. */
const NEEDED: ReadonlyMap<string, string> = new Map([
  ['ctrl+c', 'the programs in a terminal need it to be interrupted'],
  ['ctrl+d', 'the programs in a terminal need it to end their input'],
  ['ctrl+z', 'the programs in a terminal need it to be suspended'],
  ['ctrl+s', 'a terminal needs it to hold its output'],
  ['ctrl+q', 'a terminal needs it to let its output go on'],
  // A terminal with no extended keys sends these as Escape and as Backspace.
  ['ctrl+3', 'most terminals cannot tell it from escape'],
  ['ctrl+8', 'most terminals cannot tell it from backspace'],
]);

/** Why a key cannot be the prefix, in words, or null where nothing speaks against it. */
export function prefixRefusal(key: string): string | null {
  // The Docker image runs the program in a tmux of its own, and says its key here (server/docker/run.sh).
  if (key === process.env['AXIBOARD_IMAGE_KEY']) return `${keyLabel(key)} cannot be the prefix here: the tmux this container runs Axiboard in takes it, to detach`;
  const needed = NEEDED.get(key);
  return needed === undefined ? sameAs(key) : `${keyLabel(key)} cannot be the prefix: ${needed}`;
}

/** What is said of a prefix that is the tmux's own around the program. */
const taken = (key: string): string => `tmux takes ${keyLabel(key)} first: press it twice here, or choose another prefix in Settings › Shortcuts`;

/** What a text names as a prefix, as the keys are read (keyName): a key held with ctrl or alt; null for any other. */
export function asPrefix(text: string): string | null {
  const key = text.trim().toLowerCase();
  return /^(ctrl|alt)\+\S$/.test(key) && prefixRefusal(key) === null ? key : null;
}

export const PREFIX = preference<string>('prefix', DEFAULT_PREFIX, (stored) => (typeof stored === 'string' ? (asPrefix(stored) ?? undefined) : undefined));

/**
 * A prefix kept that cannot be one, as one saved before it was refused: the default is used, and that is said once. One
 * that the tmux around the program takes too is said as well.
 */
export function useRefusedPrefix(): void {
  const { dialogs } = useShell();
  const preferences = useContext(PreferencesContext);
  const { outerKey } = useHost();
  useEffect(() => {
    const kept = preferences.kept.get()[PREFIX.key];
    if (typeof kept === 'string' && asPrefix(kept) === null) {
      const why = prefixRefusal(kept.trim().toLowerCase()) ?? `${kept} cannot be the prefix`;
      dialogs.notice(`${why}. The prefix is ${keyLabel(DEFAULT_PREFIX)} again.`, 'error');
      preferences.set(PREFIX, DEFAULT_PREFIX);
    } else if (preferences.get(PREFIX) === outerKey) dialogs.notice(taken(outerKey));
  }, [dialogs, preferences, outerKey]);
}

/** What is said once a prefix is chosen. */
export const chosenText = (key: string, outerKey: string | null | undefined): string => (key === outerKey ? taken(key) : `The prefix is now ${keyLabel(key)}`);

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

interface Heard {
  /** The key after the prefix. */
  readonly run: (pressed: string) => void;
  /** A key that is a command's on its own, with no prefix: true when it ran one, and nothing else gets it. */
  readonly alone: (pressed: string) => boolean;
}

/** Takes a key from everything behind: no view and no terminal gets it. */
function keep(event: KeyEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/** The key after the prefix is the shell's: a terminal it brings the keyboard to was not written to (session-input.ts). */
function shells(typed: Typed): void {
  typed.prefixed = true;
}

/**
 * Hears the prefix before anything else does, and then the next key, which no view or terminal gets.
 * Answers whether it waits for that key.
 */
export function usePrefix(prefixKey: string, enabled: boolean, heard: Heard): boolean {
  const renderer = useRenderer();
  const typed = useTyped();
  const [waiting, setWaiting] = useState(false);
  const latest = useRef({ prefixKey, enabled, heard, waiting: false });
  latest.current = { ...latest.current, prefixKey, enabled, heard };
  useEffect(() => {
    const take = (event: KeyEvent): void => {
      const now = latest.current;
      const pressed = keyName(event);
      if (!now.enabled) return;
      if (!now.waiting && pressed !== now.prefixKey) {
        if (now.heard.alone(pressed)) keep(event);
        return;
      }
      keep(event);
      const after = now.waiting;
      now.waiting = !after;
      setWaiting(!after);
      if (!after) return;
      shells(typed);
      now.heard.run(pressed);
    };
    renderer.keyInput.prependListener('keypress', take);
    return () => {
      renderer.keyInput.off('keypress', take);
    };
  }, [renderer, typed]);
  return waiting;
}
