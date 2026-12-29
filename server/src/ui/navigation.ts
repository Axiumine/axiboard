// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the interface is: a stack of places, the top one on screen.
import type { Navigation, ViewTarget } from './contract';
import { createStore, type Store } from './store';

export interface Place {
  readonly viewId: string;
  readonly target: ViewTarget;
}

/** How many places Back remembers. */
export const PLACES = 50;

const samePlace = (a: Place, b: Place): boolean => a.viewId === b.viewId && a.target.projectId === b.target.projectId && a.target.folder === b.target.folder && a.target.sessionId === b.target.sessionId;

/** Opens a place: one that is open already comes to the top, with what it is now asked to show first. */
export function openPlace(places: readonly Place[], place: Place): readonly Place[] {
  const others = places.filter((one) => !samePlace(one, place));
  return [...others.slice(-(PLACES - 1)), place];
}

/** Back to the place before; the first one stays. */
export const closePlace = (places: readonly Place[]): readonly Place[] => (places.length > 1 ? places.slice(0, -1) : places);

/** A session that got its real id, or a new one by a fork, keeps its places. */
export function renameSession(places: readonly Place[], from: string, to: string): readonly Place[] {
  if (!places.some((place) => place.target.sessionId === from)) return places;
  return places.map((place) => (place.target.sessionId === from ? { ...place, target: { ...place.target, sessionId: to } } : place));
}

export interface NavigationHost {
  readonly navigation: Navigation;
  readonly places: Store<readonly Place[]>;
}

export function createNavigationHost(first: Place): NavigationHost {
  const places = createStore<readonly Place[]>([first]);
  return {
    places,
    navigation: {
      open: (viewId, target) => places.set((was) => openPlace(was, { viewId, target })),
      close: () => places.set(closePlace),
    },
  };
}
