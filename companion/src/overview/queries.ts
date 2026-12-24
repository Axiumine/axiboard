// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
  useEffect(() => { if (inView) store.show(viewer, names); }, [store, viewer, names, inView]);
  // Each time the app comes to the front, back from a system picker too, which for useAppActive never left it.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') store.back(); });
    return () => subscription.remove();
  }, [store]);
  useEffect(() => {
    if (online && wasLost.current) store.reconnected();
    wasLost.current = !online;
  }, [store, online]);
  return answers;
}

/** Reads these sources of a project again now; it ends when their answers are on screen, or could not be had. */
export async function readSourcesAgain(projectId: string, names: readonly SourceName[]): Promise<void> {
  await stores.of(projectId).readAgain(names);
}

/** The same for a change made elsewhere in the app, when the project's Overview or a part of it was already on screen: else nobody asked for them. */
export async function readKnownSources(projectId: string, names: readonly SourceName[]): Promise<void> {
  await stores.known(projectId)?.readAgain(names);
}

/** Pull to refresh: what is on screen is read again now, and the rest of the Overview when it comes there. */
export async function refreshSources(projectId: string, { onScreen, all }: { onScreen: readonly SourceName[]; all: readonly SourceName[] }): Promise<void> {
  const store = stores.of(projectId);
  store.changed(all.filter((name) => !onScreen.includes(name)));
  await store.readAgain(onScreen);
}

/**
 * A pull request or a merge request was seen on its own screen, and it is not open any more: an Overview that still lists it
 * reads them again. Whoever closed it, here or on the service, nothing told the computer.
 *
 * Nothing of the Overview is in view then, so the pull requests are read this once, by themselves: the answer waits in the
 * store for when the user goes back. A read that is left to the return would first show the closed one in the list.
 */
export function useClosedPull(projectId: string, repoPath: string, number: number, isClosed: boolean): void {
  useEffect(() => {
    const store = stores.known(projectId);
    const pulls = store?.answers().pulls;
    if (!isClosed || !store || pulls?.state !== 'ready') return;
    const isListed = pulls.value.parts.some((part) => part.items.some((item) => item.repoPath === repoPath && item.number === number));
    if (isListed) void store.readAgain(['pulls']);
  }, [projectId, repoPath, number, isClosed]);
}
