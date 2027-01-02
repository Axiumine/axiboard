// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the person, as the shell draws it: the block on top of the side bar, the parts of the status line, and
// what stands over the page with the keyboard to itself. Whoever reads it publishes it here (views/alerts).
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import type { SidebarRow } from './sidebar-model';
import { createStore, useStore, type Store } from './store';

/** A short text of the status line, and what a click on it does. */
export interface Chip {
  readonly text: string;
  readonly press: () => void;
}

/** What is drawn over the page; `close` takes it away. */
export type Box = (close: () => void) => ReactNode;

export interface Waiting {
  /** The rows of "Needs you" in the side bar; none while what waits is not known. */
  readonly block: Store<readonly SidebarRow[]>;
  readonly chips: Store<Readonly<Record<string, Chip>>>;
  /** It has the keyboard to itself: no key goes to what is behind it. */
  readonly box: Store<Box | null>;
  /** Axiboard's questions are the view on screen: no card of them is drawn over it. */
  readonly questionsShown: Store<boolean>;
  /** What stands under the side bar, as the box that asks for a star (views/support). */
  readonly foot: Store<ReactNode>;
  /** What is said there once, in the place of that box while it is due (views/settings). */
  readonly notice: Store<ReactNode>;
}

export const createWaiting = (): Waiting => ({ block: createStore<readonly SidebarRow[]>([]), chips: createStore<Readonly<Record<string, Chip>>>({}), box: createStore<Box | null>(null), questionsShown: createStore(false), foot: createStore<ReactNode>(null), notice: createStore<ReactNode>(null) });

export const WaitingContext = createContext<Waiting>(createWaiting());

export const useWaiting = (): Waiting => useContext(WaitingContext);

export const useBlockRows = (): readonly SidebarRow[] => useStore(useWaiting().block);

export const useChips = (): [string, Chip][] => Object.entries(useStore(useWaiting().chips));

/** Publishes the rows of the side bar's block for as long as the caller is there. */
export function useBlock(rows: readonly SidebarRow[]): void {
  const { block } = useWaiting();
  const latest = useRef(rows);
  latest.current = rows;
  // Published again when they say something else, not at each draw.
  const named = JSON.stringify(rows);
  useEffect(() => {
    block.set(() => latest.current);
  }, [block, named]);
  useEffect(() => () => block.set(() => []), [block]);
}

const without = (chips: Readonly<Record<string, Chip>>, id: string): Record<string, Chip> => Object.fromEntries(Object.entries(chips).filter(([name]) => name !== id));

/** A part of the status line under `id`, while `text` is one. */
export function useChip(id: string, text: string | null, press: () => void): void {
  const { chips } = useWaiting();
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    if (text === null) return undefined;
    chips.set((was) => ({ ...was, [id]: { text, press: () => latest.current() } }));
    return () => chips.set((was) => without(was, id));
  }, [chips, id, text]);
}
