// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A box of the notification centre, newest first, its older ones a page at a time, and what can be done with them.
import { actionsFor, deleteAllQuestion, type NotificationAction, type NotificationBox, type UserNotification } from '@axiboard/shared/notifications-model';
import { useState } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { attempt } from '../attempt';
import { keyOfAction } from './notifications-model';

interface Older {
  readonly box: NotificationBox;
  readonly items: readonly UserNotification[];
  readonly more: boolean;
}

/** The older pages the user asked for, of the box shown. */
function useOlder(box: NotificationBox) {
  const { link, dialogs } = useShell();
  const [older, setOlder] = useState<Older | null>(null);
  const shown = older?.box === box ? older : null;
  const read = async (last: UserNotification): Promise<void> => {
    await attempt(dialogs, async () => {
      const page = await link.computer('get-notifications', box, { lastAt: last.lastAt, id: last.id });
      setOlder({ box, items: [...(shown?.items ?? []), ...page.items], more: page.more });
    });
  };
  return { shown, read, forget: () => setOlder(null) };
}

/** The newest page, read again when something changes, with the older ones after it. */
export function useBox(box: NotificationBox) {
  // Read as the window reads them: a phone's list says no more of the agents' words than the phones may have.
  const newest = useLoaded(`notifications:${box}`, (engine) => engine.computer('get-notifications', box), ['notifications-changed']);
  const older = useOlder(box);
  const first = newest.data?.items ?? [];
  const known = new Set(first.map((item) => item.id));
  const items = [...first, ...(older.shown?.items ?? []).filter((item) => !known.has(item.id))];
  const more = older.shown?.more ?? newest.data?.more ?? false;
  const readOlder = async (): Promise<void> => {
    const last = items.at(-1);
    if (last) await older.read(last);
  };
  const reload = (): void => {
    older.forget();
    newest.reload();
  };
  return { newest, items, more, readOlder, reload };
}

type Box = ReturnType<typeof useBox>;

function useMoves(box: NotificationBox, state: Box) {
  const { link, dialogs } = useShell();
  const done = async (ask: () => Promise<unknown>): Promise<void> => {
    await attempt(dialogs, ask);
    state.reload();
  };
  // The last `true`: what was sent to this computer is in its boxes too, and goes with the rest.
  const moveAll = async (action: NotificationAction, upTo: number): Promise<void> => {
    if (action.to === 'deleted') {
      const count = Number(state.newest.data?.counts[box]);
      if (!(await dialogs.confirm({ title: 'Are you sure?', text: deleteAllQuestion(box, count), yes: action.label, danger: true }))) return;
      return done(() => link.request('delete-all-notifications', box, upTo, true));
    }
    const to = action.to;
    await done(() => link.request('move-all-notifications', box, to, upTo, true));
  };
  return {
    one: (action: NotificationAction, item: UserNotification) => done(() => (action.to === 'deleted' ? link.request('delete-notifications', [item.id]) : link.request('move-notifications', [item.id], action.to))),
    all: async (action: NotificationAction): Promise<void> => {
      // Up to the newest one on the screen: what arrives meanwhile stays.
      for (const { lastAt } of state.items.slice(0, 1)) await moveAll(action, lastAt);
    },
  };
}

/** The keys of the box: those of the selected notification, those of all of them, and the older ones. */
export function useBoxKeys(box: NotificationBox, state: Box, selected: UserNotification | undefined): KeyBinding[] {
  const moves = useMoves(box, state);
  const { one, all } = actionsFor(box);
  const keys: KeyBinding[] = [];
  if (selected) keys.push(...one.map((action) => ({ key: keyOfAction(action, false), label: action.label.toLowerCase(), run: () => void moves.one(action, selected) })));
  if (state.items.length) keys.push(...all.map((action) => ({ key: keyOfAction(action, true), label: action.label.toLowerCase(), run: () => void moves.all(action) })));
  if (state.more) keys.push({ key: 'o', label: 'older', run: () => void state.readOlder() });
  return keys;
}
