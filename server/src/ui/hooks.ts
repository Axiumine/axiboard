// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks every view uses: the engine, the dialogs and the navigation come from the shell through one context.
import { useKeyboard } from '@opentui/react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Link, LinkEvent } from '../link/link';
import type { Dialogs, KeyBinding, Navigation } from './contract';
import { createUnsaved, leaving, unsavedOf, type Unsaved } from './unsaved';

export interface Shell {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  /** False while a dialog or the palette has the keyboard. */
  readonly keysFree: boolean;
  /** Tells the status line which keys work now. Answers how to take them back. */
  readonly showKeys: (bindings: readonly KeyBinding[]) => () => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('This view is outside the shell');
  return shell;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Hears events of the engine for as long as the view is there. */
export function useEngineEvent(listener: (event: LinkEvent) => void): void {
  const { link } = useShell();
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => link.onEvent((event) => latest.current(event)), [link]);
}

export interface Loaded<T> {
  /** The last answer: it stays while it is read again, and after an error. */
  readonly data: T | undefined;
  readonly error: string | null;
  readonly loading: boolean;
  readonly reload: () => void;
}

/**
 * Reads something of the engine, and reads it again when `key` changes or when one of the events comes.
 * `read` is the latest one given; an answer that comes after a newer question is dropped.
 */
export function useLoaded<T>(key: string, read: (link: Link) => Promise<T>, events: readonly LinkEvent['event'][] = []): Loaded<T> {
  const { link } = useShell();
  const [state, setState] = useState<Omit<Loaded<T>, 'reload'> & { key: string }>({ key, data: undefined, error: null, loading: true });
  const latest = useRef(read);
  latest.current = read;
  const asked = useRef(0);
  const reload = useCallback(() => {
    const mine = ++asked.current;
    const settle = (next: { data?: T; error: string | null }): void => {
      if (mine !== asked.current) return;
      setState((was) => {
        const kept = was.key === key ? was.data : undefined;
        return { key, data: 'data' in next ? next.data : kept, error: next.error, loading: false };
      });
    };
    setState((was) => ({ ...was, loading: true }));
    latest.current(link).then(
      (data) => settle({ data, error: null }),
      (error: unknown) => settle({ error: messageOf(error) }),
    );
  }, [link, key]);
  useEffect(() => {
    reload();
    return () => {
      asked.current += 1;
    };
  }, [reload]);
  useEngineEvent(({ event }) => {
    if (events.some((one) => one === event)) reload();
  });
  return { data: state.key === key ? state.data : undefined, error: state.error, loading: state.loading, reload };
}

/** The name of a pressed key as KeyBinding writes it. */
export function keyName(key: { name: string; ctrl: boolean; shift: boolean; meta: boolean }): string {
  return [key.ctrl && 'ctrl', key.meta && 'alt', key.shift && 'shift', key.name].filter(Boolean).join('+');
}

/** How many text fields have the keyboard: while one has it, a letter is text and runs no key of a view. */
export interface Typing {
  count: number;
}

export const TypingContext = createContext<Typing>({ count: 0 });

/** A component with a text field says when it has the keyboard. */
export function useTyping(active: boolean): void {
  const typing = useContext(TypingContext);
  useEffect(() => {
    if (!active) return undefined;
    typing.count += 1;
    return () => {
      typing.count -= 1;
    };
  }, [active, typing]);
}

const EDITING = new Set(['space', 'backspace', 'delete', 'left', 'right', 'home', 'end']);

/** Whether a text field takes this key: a character, or a key that moves in the text or takes of it. */
export function isTextKey(key: { name: string; ctrl: boolean; meta: boolean }): boolean {
  return !key.ctrl && !key.meta && (key.name.length === 1 || EDITING.has(key.name));
}

export const UnsavedContext = createContext<Unsaved>(createUnsaved());

/**
 * Says what a view holds that is not saved ('the note', 'your edits of main.ts'), or null. While it says something,
 * opening another view, going back and quitting ask first. Answers how to say at once that it is saved, for a view that
 * saves and leaves in one go. With `goesOn`, what is named goes on with no view: only quitting asks then.
 */
export function useUnsaved(what: string | null, goesOn = false): () => void {
  const { holders } = useContext(UnsavedContext);
  const latest = useRef(what);
  latest.current = what;
  const stays = useRef(goesOn);
  stays.current = goesOn;
  useEffect(() => {
    const read = (away?: boolean): string | null => (away && stays.current ? null : latest.current);
    holders.add(read);
    return () => {
      holders.delete(read);
    };
  }, [holders]);
  return useCallback(() => {
    latest.current = null;
  }, []);
}

/**
 * The unsaved of one part of a view, as a tab or a side: closing it asks about that alone, and leaving the screen asks
 * about it too.
 */
export function useOwnUnsaved(): Unsaved {
  const all = useContext(UnsavedContext);
  const [own] = useState(createUnsaved);
  useEffect(() => {
    const read = (): string | null => unsavedOf(own).join(', ') || null;
    all.holders.add(read);
    return () => {
      all.holders.delete(read);
    };
  }, [all, own]);
  return own;
}

/** For what a view replaces within itself, as another file in its editor: asks first when something is not saved. */
export function useMayLeave(): (go: () => void) => void {
  const { dialogs } = useShell();
  const unsaved = useContext(UnsavedContext);
  return useCallback((go) => leaving(unsaved, dialogs, go), [unsaved, dialogs]);
}

/** How many filters hold Escape now: while one does, Escape clears it and no page goes back. */
const filtersHeld = { count: 0 };

/** A list with a filter says when Escape is its own. */
export function useHoldsEscape(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    filtersHeld.count += 1;
    return () => {
      filtersHeld.count -= 1;
    };
  }, [active]);
}

/** Read when Escape is pressed: whether a filter takes it. */
export const escapeIsHeld = (): boolean => filtersHeld.count > 0;

/** The bindings as the shell keeps them: each runs the latest one given for its key, also when run from the list of keys. */
const standIns = (latest: { readonly current: readonly KeyBinding[] }): KeyBinding[] => latest.current.map((binding) => ({ ...binding, run: () => latest.current.find((one) => one.key === binding.key)?.run() }));

/** The keys of a view: they work, and show in the status line, only while it is focused and no dialog is open. */
export function useKeys(focused: boolean, bindings: readonly KeyBinding[]): void {
  const { keysFree, showKeys } = useShell();
  const typing = useContext(TypingContext);
  const live = focused && keysFree;
  const shown = bindings.map(({ key, label }) => `${key}=${label ?? ''}`).join('\n');
  const latest = useRef(bindings);
  latest.current = bindings;
  useEffect(() => (live ? showKeys(standIns(latest)) : undefined), [live, shown, showKeys]);
  useKeyboard((key) => {
    if (!live || (typing.count > 0 && isTextKey(key))) return;
    const pressed = keyName(key);
    const binding = latest.current.find((one) => one.key === pressed);
    if (!binding) return;
    key.preventDefault();
    binding.run();
  });
}
