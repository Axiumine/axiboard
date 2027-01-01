// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources the widgets need, asked for as the desktop and the phone ask for them (shared/src/overview/source-store.ts).
import { SourceStores, tickOf, type SourceStore } from '@axiboard/shared/overview/source-store';
import type { SourceName } from '@axiboard/shared/overview/sources';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { messageOf, useEngineEvent, useShell } from '../../ui/hooks';
import type { Link } from '../../link/link';

const STORES = new WeakMap<Link, SourceStores>();

export function storesOf(link: Link): SourceStores {
  const made = STORES.get(link);
  if (made) return made;
  const stores = new SourceStores({
    // As the window reads them: a phone's answer has no word of an agent where the user keeps them off the phones.
    ask: (projectId, name, force) => link.computer('read-overview-source', projectId, name, { force }),
    isInSight: () => true,
    textIn: messageOf,
  });
  STORES.set(link, stores);
  return stores;
}

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

export interface Sources {
  readonly answers: WidgetInput['sources'];
  readonly store: SourceStore;
}

/** Every answer there is of the project, while the ones in `names` are kept up to date. */
export function useSources(projectId: string, names: readonly SourceName[]): Sources {
  const { link } = useShell();
  const store = storesOf(link).of(projectId);
  const [viewer] = useState(() => Symbol('viewer'));
  const answers = useSyncExternalStore(store.subscribe, store.answers, store.answers);
  const key = names.join();
  useEngineEvent(({ event, args }) => {
    if (event !== 'overview-source-changed') return;
    const [changed, sources] = args;
    if ((changed === null || changed === projectId) && isList(sources)) store.changed(names.filter((name) => sources.includes(name)));
  });
  useEffect(() => () => store.leave(viewer), [store, viewer]);
  useEffect(() => {
    store.show(viewer, names);
    const timer = setInterval(() => store.tick(), tickOf(names));
    return () => clearInterval(timer);
  }, [store, viewer, key]); // eslint-disable-line react-hooks/exhaustive-deps -- the names are read through their key
  return { answers, store };
}
