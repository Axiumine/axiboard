// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the user in every project, kept up to date as the desktop keeps it: the sessions of all of them at once,
// then the factory, the queue, the pull requests and the setup of each, from the same stores as the Overviews.
import { isList } from '@axiboard/shared/is-record';
import { EVERYWHERE, everyNeed, isKnown, PROJECT_NEEDS, type EveryNeed } from '@axiboard/shared/overview/everywhere';
import { tickOf, type SourceStore } from '@axiboard/shared/overview/source-store';
import type { SourceName } from '@axiboard/shared/overview/sources';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import type { Project } from '@axiboard/shared/remote/dto';
import { useEffect, useRef, useState } from 'react';
import { present } from '../../../../src/common/present';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { useNow } from '../attempt';
import { storesOf } from '../overview/use-sources';

/** One store to keep up to date, and what to read of it. */
type Wanted = readonly [string, readonly SourceName[]];

interface Held {
  readonly id: string;
  readonly names: readonly SourceName[];
  readonly store: SourceStore;
}

const WAITING: readonly SourceName[] = ['waiting'];
const ALL: readonly SourceName[] = [...WAITING, ...PROJECT_NEEDS];
const PACE_MS = tickOf(ALL);
/** How often the ages are told again. */
const CLOCK_MS = 30_000;

// A project marked as done is not read: only its sessions can ask.
const wantedOf = (projects: readonly Project[]): Wanted[] => [[EVERYWHERE, WAITING], ...projects.map(({ id, status }): Wanted => [id, status === 'done' ? [] : PROJECT_NEEDS])];

/** The answers of each store, by the project's id. */
type Read = ReadonlyMap<string, WidgetInput['sources']>;

/** The answers of the stores of the projects, and the stores, for as long as the caller is there. */
function useStores(projects: readonly Project[] | null) {
  const { link } = useShell();
  const [viewer] = useState(() => Symbol('needs'));
  const [read, setRead] = useState<Read | null>(null);
  const held = useRef<readonly Held[]>([]);
  // Which projects are read, and not their order: one that becomes the most recent is the same to read.
  const named = projects?.map(({ id, status }) => `${id}:${status === 'done'}`).sort((a, b) => a.localeCompare(b));
  const key = named ? named.join() : null;
  // The effect reads them through their key, which says all it takes of them.
  const latest = useRef(projects);
  latest.current = projects;
  useEffect(() => {
    const listed = latest.current;
    if (listed === null || key === null || !link.has('read-overview-source')) return undefined;
    const all = storesOf(link);
    const mine: Held[] = [];
    const ends: (() => void)[] = [];
    const draw = (): void => setRead(new Map(mine.map(({ id, store }) => [id, store.answers()])));
    for (const [id, names] of wantedOf(listed)) {
      const store = all.of(id);
      mine.push({ id, names, store });
      // In use from here: the stores of the next projects do not push it out.
      ends.push(store.subscribe(draw));
      store.show(viewer, names);
    }
    held.current = mine;
    draw();
    const timer = setInterval(() => mine.forEach(({ store }) => store.tick()), PACE_MS);
    timer.unref();
    return () => {
      clearInterval(timer);
      ends.forEach((end) => end());
      mine.forEach(({ store }) => store.leave(viewer));
    };
  }, [link, key, viewer]);
  useEngineEvent(({ event, args }) => {
    if (event !== 'overview-source-changed') return;
    const [changed, sources] = args;
    if (!isList(sources)) return;
    const names = ALL.filter((name) => sources.includes(name));
    for (const { id, store } of held.current) if (changed === null || changed === id || id === EVERYWHERE) store.changed(names);
  });
  const readAgain = async (): Promise<void> => {
    await Promise.all(held.current.map(({ store, names }) => store.readAgain(names)));
  };
  // The last answers stand while other projects are read: what waits never goes away for a moment.
  return { answers: read, readAgain };
}

export interface Needs {
  /** null until what the sessions ask is known. */
  readonly needs: readonly EveryNeed[] | null;
  /** Why what the sessions ask could not be read, when it never was. */
  readonly error: string | null;
  readonly readAgain: () => Promise<void>;
}

/** `projects` is null while they are read. */
export function useEveryNeed(projects: readonly Project[] | null): Needs {
  const { answers, readAgain } = useStores(projects);
  const now = useNow(CLOCK_MS);
  if (projects === null || answers === null) return { needs: null, error: null, readAgain };
  const { waiting } = present(answers.get(EVERYWHERE), 'the store of all the projects');
  // A project that has just appeared has nothing read yet.
  const read = projects.map(({ id, name }) => ({ id, name, sources: answers.get(id) ?? {} }));
  const error = waiting?.state === 'error' && !waiting.last ? waiting.message : null;
  return { needs: waiting && isKnown(read, waiting) ? everyNeed(read, waiting, now) : null, error, readAgain };
}
