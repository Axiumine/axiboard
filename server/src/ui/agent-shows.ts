// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What agents propose or open for each session, as the desktop's panel beside a terminal keeps it: the changes that wait
// for a yes, the files opened, and what open_in_axiboard asked while the terminal was in use. One of each for a Link,
// kept while the interface runs.
import { applyDiffEvent, type PendingDiff, type PendingDiffs } from '@axiboard/shared/ide-diffs';
import type { Link } from '../link/link';
import type { ViewTarget } from './contract';
import { createStore, useStore, type Store } from './store';

export interface ShownFile {
  readonly filePath: string;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  /** How many times it was shown again: each time it is read anew, as the desktop's tab is. */
  readonly round?: number | undefined;
}

export interface Asked {
  readonly viewId: string;
  readonly target: ViewTarget;
  /** What it asks to show, in words. */
  readonly label: string;
}

export interface SessionShows {
  /** The files open beside the terminal, each once. */
  readonly files: readonly ShownFile[];
  readonly active: string | null;
  readonly asked: Asked | null;
  /** The user closed the panel: it stays so until something new comes. */
  readonly closed: boolean;
  /** Files asked for while the terminal was in use: they wait until the user stops typing, or asks. */
  readonly held: readonly ShownFile[];
}

export interface Shows {
  readonly diffs: PendingDiffs;
  readonly sessions: Readonly<Record<string, SessionShows | undefined>>;
}

export const NONE: SessionShows = { files: [], active: null, asked: null, closed: false, held: [] };

const stores = new WeakMap<Link, Store<Shows>>();
const typed = new WeakMap<Link, Map<string, number>>();

export function showsOf(link: Link): Store<Shows> {
  const known = stores.get(link);
  if (known) return known;
  const made = createStore<Shows>({ diffs: {}, sessions: {} });
  stores.set(link, made);
  return made;
}

export const useShows = (link: Link): Shows => useStore(showsOf(link));

export const sessionShows = (shows: Shows, sessionId: string): SessionShows => shows.sessions[sessionId] ?? NONE;

export const diffsOf = (shows: Shows, sessionId: string): PendingDiff[] => Object.values(shows.diffs).filter((diff) => diff.sessionId === sessionId);

function change(link: Link, sessionId: string, next: (was: SessionShows) => SessionShows): void {
  showsOf(link).set((was) => {
    const before = sessionShows(was, sessionId);
    const made = next(before);
    return made === before ? was : { ...was, sessions: { ...was.sessions, [sessionId]: made } };
  });
}

/** A file gets its tab, or the tab it has goes to the new place, and it comes in front. */
export function showFile(link: Link, sessionId: string, file: ShownFile): void {
  change(link, sessionId, (was) => {
    const there = was.files.some((one) => one.filePath === file.filePath);
    const again = (one: ShownFile): ShownFile => (one.filePath === file.filePath ? { ...file, round: (one.round ?? 0) + 1 } : one);
    const files = there ? was.files.map(again) : [...was.files, file];
    return { ...was, files, active: file.filePath, closed: false };
  });
}

export const holdFile = (link: Link, sessionId: string, file: ShownFile): void => change(link, sessionId, (was) => ({ ...was, held: [...was.held.filter((one) => one.filePath !== file.filePath), file] }));

export const dropHeld = (link: Link, sessionId: string): void => change(link, sessionId, (was) => (was.held.length ? { ...was, held: [] } : was));

/** The files that waited get their tabs. */
export function showHeld(link: Link, sessionId: string): void {
  for (const file of sessionShows(showsOf(link).get(), sessionId).held) showFile(link, sessionId, file);
  dropHeld(link, sessionId);
}

export const selectFile = (link: Link, sessionId: string, filePath: string): void => change(link, sessionId, (was) => ({ ...was, active: filePath }));

export function closeFile(link: Link, sessionId: string, filePath: string): void {
  change(link, sessionId, (was) => {
    const files = was.files.filter((one) => one.filePath !== filePath);
    return { ...was, files, active: files.at(-1)?.filePath ?? null };
  });
}

export const closePanel = (link: Link, sessionId: string, closed = true): void => change(link, sessionId, (was) => (was.closed === closed ? was : { ...was, closed }));

export const ask = (link: Link, sessionId: string, asked: Asked | null): void => change(link, sessionId, (was) => (was.asked === asked ? was : { ...was, asked }));

/** One event of the diffs; a new one brings back the panel of its session. */
export function diffEvent(link: Link, event: string, args: readonly unknown[]): void {
  showsOf(link).set((was) => {
    const diffs = applyDiffEvent(was.diffs, event, args);
    return diffs === was.diffs ? was : { ...was, diffs };
  });
  const [sessionId] = args;
  if (event === 'mcp-open-diff' && typeof sessionId === 'string') closePanel(link, sessionId, false);
}

/** The diffs that opened before the interface heard of them; those heard meanwhile stay. */
export const knownDiffs = (link: Link, diffs: PendingDiffs): void => showsOf(link).set((was) => ({ ...was, diffs: { ...diffs, ...was.diffs } }));

/** A session that got another id keeps what is shown beside it (its diffs move by their event). */
export function rekeyShows(link: Link, from: string, to: string): void {
  showsOf(link).set((was) => {
    const kept = was.sessions[from];
    if (!kept || from === to) return was;
    const others = Object.fromEntries(Object.entries(was.sessions).filter(([id]) => id !== from));
    return { ...was, sessions: { ...others, [to]: kept } };
  });
}

/** The user typed in the session's terminal. */
export function noteTyped(link: Link, sessionId: string, now = Date.now()): void {
  const times = typed.get(link) ?? new Map<string, number>();
  times.set(sessionId, now);
  typed.set(link, times);
}

/** So long after the last key the terminal is still in use: nothing takes the keyboard from it. */
export const IN_USE_MS = 10_000;

/** How long the terminal is still in use; 0 or less when it is not. */
export const inUseFor = (link: Link, sessionId: string, now = Date.now()): number => (typed.get(link)?.get(sessionId) ?? Number.NEGATIVE_INFINITY) + IN_USE_MS - now;

export const inUse = (link: Link, sessionId: string, now = Date.now()): boolean => inUseFor(link, sessionId, now) > 0;
