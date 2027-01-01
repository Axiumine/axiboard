// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer has one attachment to a session's terminal for each client, and one size. So of the boxes on screen that
// show one session, one holds its terminal: the last that was in front, else the first drawn. The others only say so.
import { useLayoutEffect, useState } from 'react';
import type { Link } from '../../link/link';
import { createStore, useStore, type Store } from '../../ui/store';

/** The boxes of each session on screen, the holder first. */
type Boxes = ReadonlyMap<string, readonly symbol[]>;

const engines = new WeakMap<Link, Store<Boxes>>();

function boxesOf(link: Link): Store<Boxes> {
  const known = engines.get(link);
  if (known) return known;
  const made = createStore<Boxes>(new Map());
  engines.set(link, made);
  return made;
}

const without = (boxes: readonly symbol[], box: symbol): symbol[] => boxes.filter((one) => one !== box);

/** The boxes with those of one session changed. */
function changed(was: Boxes, sessionId: string, change: (boxes: readonly symbol[]) => readonly symbol[]): Boxes {
  const next = new Map(was);
  const boxes = change(was.get(sessionId) ?? []);
  if (boxes.length) next.set(sessionId, boxes);
  else next.delete(sessionId);
  return next;
}

const gone = (was: Boxes, sessionId: string, box: symbol): Boxes => changed(was, sessionId, (boxes) => without(boxes, box));

/** Whether this box is the one that shows the session's terminal, and undefined until it is said. A box in front takes it. */
export function useHolds(link: Link, sessionId: string, front: boolean): boolean | undefined {
  const [me] = useState(() => Symbol('terminal box'));
  const store = boxesOf(link);
  // Before anything is attached: two boxes drawn at once must not both attach.
  useLayoutEffect(() => {
    store.set((was) => changed(was, sessionId, (boxes) => [...without(boxes, me), me]));
    return () => store.set((was) => gone(was, sessionId, me));
  }, [store, sessionId, me]);
  useLayoutEffect(() => {
    if (front) store.set((was) => changed(was, sessionId, (boxes) => [me, ...without(boxes, me)]));
  }, [store, sessionId, me, front]);
  const holder = useStore(store).get(sessionId)?.[0];
  return holder === undefined ? undefined : holder === me;
}
