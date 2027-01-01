// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last output of each session that died on its own, as the engine handed it over when it ended
// (engine/last-output.ts): a box drawn for one that is not running shows it, as the desktop keeps its terminal.
import { useEffect, useRef } from 'react';
import type { Link } from '../../link/link';
import { useShell } from '../../ui/hooks';
import { createStore, useStore, type Store } from '../../ui/store';

/** The most sessions kept: the one that ended longest ago goes. */
export const MOST_KEPT = 20;

type Outputs = ReadonlyMap<string, string>;

const engines = new WeakMap<Link, Store<Outputs>>();

export function outputsOf(link: Link): Store<Outputs> {
  const known = engines.get(link);
  if (known) return known;
  const made = createStore<Outputs>(new Map());
  engines.set(link, made);
  return made;
}

/** Keeps what a session wrote last; with null, as when the user ended it, what was kept goes. */
export function keepOutput(link: Link, sessionId: string, output: string | null): void {
  outputsOf(link).set((was) => {
    if (output === null && !was.has(sessionId)) return was;
    const others = [...was].filter(([id]) => id !== sessionId);
    const all: [string, string][] = output === null ? others : [...others, [sessionId, output]];
    return new Map(all.slice(-MOST_KEPT));
  });
}

export function rekeyOutput(link: Link, from: string, to: string): void {
  const kept = outputsOf(link).get().get(from);
  if (kept === undefined) return;
  keepOutput(link, from, null);
  keepOutput(link, to, kept);
}

/** Calls `show` with what the session wrote last, once the box knows that it ended. */
export function useKeptOutput(sessionId: string, ended: boolean, show: (output: string) => void): void {
  const { link } = useShell();
  const kept = useStore(outputsOf(link)).get(sessionId);
  const latest = useRef(show);
  latest.current = show;
  useEffect(() => {
    if (ended && kept !== undefined) latest.current(kept);
  }, [ended, kept]);
}
