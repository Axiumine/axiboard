// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the user in every project (shared/src/overview/everywhere.ts), kept up to date: the sessions of all of
// them at once, then the factory, the queue, the pull requests and the setup of each, from the same stores as the
// widgets of their Overviews (views/overview/source-store.ts).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { everyNeed, EVERYWHERE, isKnown, PROJECT_NEEDS, type EveryNeed } from '../../../../shared/src/overview/everywhere';
import { tickOf } from '../../../../shared/src/overview/source-store';
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { WaitingSource } from '../../../../shared/src/overview/sources-sessions';
import type { SourceAnswer } from '../../../../shared/src/overview/sources';
import type { WidgetInput } from '../../../../shared/src/overview/widget';
import { present } from '../../../common/present';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { sourcesOf } from '../overview/source-store';

export interface NeedsProjectRef {
  id: string;
  name: string;
  /** A project marked as done is not read: only its sessions can ask. */
  done: boolean;
}

/** One store to keep up to date, and the sources to read in it. */
type Wanted = readonly [string, readonly SourceName[]];

const WAITING: readonly SourceName[] = ['waiting'];
const PACE_MS = tickOf([...WAITING, ...PROJECT_NEEDS]);
/** How often the ages on screen are told again. */
const CLOCK_MS = 30_000;

/** The answers of each store in `wanted`, in its order. The same array while none of them changes. */
function useStores(wanted: readonly Wanted[]): WidgetInput['sources'][] {
  const [viewer] = useState(() => Symbol('needs'));
  const { subscribe, answers } = useMemo(() => {
    const stores = wanted.map(([id]) => sourcesOf(id));
    let last: WidgetInput['sources'][] = [];
    return {
      subscribe: (listener: () => void) => {
        const ends = stores.map((store) => store.subscribe(listener));
        return () => ends.forEach((end) => end());
      },
      answers: () => {
        const next = stores.map((store) => store.answers());
        if (next.length !== last.length || next.some((value, i) => value !== last[i])) last = next;
        return last;
      },
    };
  }, [wanted]);
  useEffect(() => {
    for (const [id, names] of wanted) sourcesOf(id).show(viewer, names);
    const tick = setInterval(() => wanted.forEach(([id]) => sourcesOf(id).tick()), PACE_MS);
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') wanted.forEach(([id]) => sourcesOf(id).back());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisibility);
      wanted.forEach(([id]) => sourcesOf(id).leave(viewer));
    };
  }, [wanted, viewer]);
  useIpcEvent(optionalApi()?.onOverviewSourceChanged, (changed, sources) => {
    for (const [id] of wanted) if (changed === null || changed === id || id === EVERYWHERE) sourcesOf(id).changed(sources);
  });
  return useSyncExternalStore(subscribe, answers, answers);
}

function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Null until what the sessions ask is known. */
export function useEveryNeed(projects: readonly NeedsProjectRef[]): EveryNeed[] | null {
  const key = projects.map(({ id, done }) => `${id}:${done}`).join();
  // The list is drawn again with each load of the projects: the stores are kept while they are the same ones.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says all that is read of `projects`
  const wanted = useMemo((): Wanted[] => [[EVERYWHERE, WAITING], ...projects.map((p): Wanted => [p.id, p.done ? [] : PROJECT_NEEDS])], [key]);
  const [everywhere, ...each] = useStores(wanted);
  const now = useClock();
  const waiting: SourceAnswer<WaitingSource> | undefined = everywhere?.waiting;
  const read = projects.map(({ id, name }, i) => ({ id, name, sources: present(each[i], 'the store of the project') }));
  return waiting && isKnown(read, waiting) ? everyNeed(read, waiting, now) : null;
}
