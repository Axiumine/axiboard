// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { onComputerChange, onDesktopEvent, request, useConnection } from '@/store/connection';
import { SourceStores, tickOf } from '@axiboard/shared/overview/source-store';
import { longestAnswerMs, SOURCE_KINDS, type SourceAnswer, type SourceName } from '@axiboard/shared/overview/sources';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { failureText, isOnline } from './failure-text';

// The sources the widgets on screen need. When each is asked for is shared/src/overview/source-store.ts, the same as the
// desktop's; here is how to ask the computer, and what this app knows of being in sight and connected.

/** What the answer can take to come here, when the computer used all the time it gives a source. */
const WAY_MS = 10_000;
/** How long a pull to refresh waits for what is on screen: the slowest source takes minutes. */
const PULL_MS = 10_000;

async function ask(projectId: string, name: SourceName, force: boolean): Promise<SourceAnswer<unknown> | null> {
  try {
    return await request('read-overview-source', [projectId, name, { force }], { timeoutMs: longestAnswerMs(SOURCE_KINDS[name]) + WAY_MS });
  } catch (error) {
    // The connection went on the way: the app says that by itself, and what was read stays.
    if (!isOnline()) return null;
    throw error;
  }
}

const stores = new SourceStores({
  ask,
  isInSight: () => isOnline() && AppState.currentState !== 'background',
  textIn: failureText,
});
// The same project is another one on another computer.
onComputerChange(() => stores.clear());

/** Every answer the app has of the project, while it keeps up to date the ones in `names`, those of what the caller has on screen; `inView` false while its tab or its screen is not. */
export function useSources(projectId: string, names: readonly SourceName[], inView: boolean): WidgetInput['sources'] {
  const [store] = useState(() => stores.of(projectId));
  const [viewer] = useState(() => Symbol('viewer'));
  const answers = useSyncExternalStore(store.subscribe, store.answers, store.answers);
  const online = useConnection((s) => s.status.state === 'online');
  const wasLost = useRef(false);

  useEffect(() => {
    if (!inView) return undefined;
    const off = onDesktopEvent((event, args) => {
      if (event === 'overview-source-changed' && (args[0] === null || args[0] === projectId)) store.changed(args[1]);
    });
    return () => {
      off();
      store.leave(viewer);
    };
  }, [store, viewer, projectId, inView]);
  const pace = tickOf(names);
  useEffect(() => {
    if (!inView) return undefined;
    const timer = setInterval(() => store.tick(), pace);
    return () => clearInterval(timer);
  }, [store, pace, inView]);
  useEffect(() => {
    if (inView) store.show(viewer, names);
  }, [store, viewer, names, inView]);
  // Each time the app comes to the front, back from a system picker too, which for useAppActive never left it.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') store.back();
    });
    return () => subscription.remove();
  }, [store]);
  useEffect(() => {
    if (online && wasLost.current) store.reconnected();
    wasLost.current = !online;
  }, [store, online]);
  return answers;
}

/** The sources of one project to keep up to date. */
export type Wanted = { projectId: string; names: readonly SourceName[] };

/** What several projects have, each under its id; `inView` false while nothing of it is on screen. */
export function useEverySources(wanted: readonly Wanted[], inView: boolean): Readonly<Record<string, WidgetInput['sources']>> {
  const [viewer] = useState(() => Symbol('viewer'));
  const key = wanted.map(({ projectId, names }) => `${projectId}:${names.join()}`).join(' ');
  // The same list for as long as it asks for the same.
  const [held, setHeld] = useState({ key, wanted });
  if (held.key !== key) setHeld({ key, wanted });
  const current = held.wanted;
  const [snapshot] = useState(() => new Snapshot());
  const subscribe = useCallback(
    (changed: () => void) => {
      const offs = current.map(({ projectId }) => stores.of(projectId).subscribe(changed));
      return () => offs.forEach((off) => off());
    },
    [current],
  );
  const read = () => snapshot.of(current);
  const answers = useSyncExternalStore(subscribe, read, read);
  const online = useConnection((s) => s.status.state === 'online');
  const wasLost = useRef(false);
  useEffect(() => {
    if (!inView) return undefined;
    const off = onDesktopEvent((event, args) => {
      if (event !== 'overview-source-changed') return;
      for (const { projectId } of current) if (args[0] === null || args[0] === projectId) stores.of(projectId).changed(args[1]);
    });
    const show = () => current.forEach(({ projectId, names }) => stores.of(projectId).show(viewer, names));
    show();
    const timer = setInterval(() => current.forEach(({ projectId }) => stores.of(projectId).tick()), tickOf(current.flatMap(({ names }) => names)));
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') current.forEach(({ projectId }) => stores.of(projectId).back());
    });
    return () => {
      off();
      state.remove();
      clearInterval(timer);
      current.forEach(({ projectId }) => stores.of(projectId).leave(viewer));
    };
  }, [current, viewer, inView]);
  useEffect(() => {
    if (online && wasLost.current) current.forEach(({ projectId }) => stores.of(projectId).reconnected());
    wasLost.current = !online;
  }, [current, online]);
  return answers;
}

/** The answers of several projects, the same object until one of them changes. */
class Snapshot {
  #parts: WidgetInput['sources'][] = [];
  #ids = '';
  #all: Record<string, WidgetInput['sources']> = {};

  of(wanted: readonly Wanted[]): Record<string, WidgetInput['sources']> {
    const parts = wanted.map(({ projectId }) => stores.of(projectId).answers());
    const ids = wanted.map(({ projectId }) => projectId).join(' ');
    if (ids === this.#ids && parts.every((part, index) => part === this.#parts[index])) return this.#all;
    this.#ids = ids;
    this.#parts = parts;
    this.#all = Object.fromEntries(wanted.map(({ projectId }, index) => [projectId, parts[index] as WidgetInput['sources']]));
    return this.#all;
  }
}

/** Reads these sources of a project again now; it ends when their answers are on screen, or could not be had. */
export async function readSourcesAgain(projectId: string, names: readonly SourceName[]): Promise<void> {
  await stores.of(projectId).readAgain(names);
}

/** What the app has of a project's Overview, when that or a part of it was already on screen. */
export const knownAnswers = (projectId: string): WidgetInput['sources'] | undefined => stores.known(projectId)?.answers();

/** The same for a change made elsewhere in the app, when the project's Overview or a part of it was already on screen: else nobody asked for them. */
export async function readKnownSources(projectId: string, names: readonly SourceName[]): Promise<void> {
  await stores.known(projectId)?.readAgain(names);
}

/** Pull to refresh: what is on screen is read again now, and the rest of the Overview when it comes there. A read that takes long goes on after it ends. */
export async function refreshSources(projectId: string, { onScreen, all }: { onScreen: readonly SourceName[]; all: readonly SourceName[] }): Promise<void> {
  const store = stores.of(projectId);
  store.changed(all.filter((name) => !onScreen.includes(name)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    store.readAgain(onScreen),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, PULL_MS);
    }),
  ]);
  clearTimeout(timer);
}
