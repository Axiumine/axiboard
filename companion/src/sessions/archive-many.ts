// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import type { SheetOption } from '@/components/Sheet';
import { request, useConnection } from '@/store/connection';
import type { Session } from './model';
import { refreshSessionLists } from './refresh';
import { isLive } from './search-stop';
import type { Card, ListGroup } from './view';

/** Every session that cards stand for, the closed ones of the same conversation too, as far as it can be archived. */
export const sessionsOf = (cards: readonly Card[]): Session[] => cards.flatMap(({ session, earlier }) => [session, ...earlier]).filter(({ archived, type }) => !archived && type !== 'terminal');

/** Stops what runs, then archives it, one session after another, as on the desktop. */
async function archiveAll(sessions: readonly Session[]): Promise<void> {
  const { live } = useConnection.getState();
  try {
    for (const { sessionId } of sessions) {
      if (isLive(live[sessionId])) await request('stop-session', [sessionId]);
      await request('archive-session', [sessionId, 1]);
    }
  } catch (err) {
    Alert.alert('That did not work', err instanceof Error ? err.message : String(err));
  } finally {
    void useConnection.getState().refreshLive();
    refreshSessionLists();
  }
}

/** Asks with `question`, then archives them. */
export function askToArchive(question: string, sessions: readonly Session[]): void {
  Alert.alert(question, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Archive', style: 'destructive', onPress: () => void archiveAll(sessions) },
  ]);
}

/** "3 older sessions", "1 session". */
export const countOf = (count: number, what = 'session'): string => `${count} ${what}${count === 1 ? '' : 's'}`;

/** In the menu of a closed session that stands for others of its conversation, or that is one of them: all of them, archived. */
export function groupOptions(groups: readonly ListGroup[], session: Session | null): SheetOption[] {
  const card = session && groups.flatMap(({ cards, older }) => [...cards, ...older]).find((one) => one.session.sessionId === session.sessionId || one.earlier.some(({ sessionId }) => sessionId === session.sessionId));
  const sessions = card?.earlier.length ? sessionsOf([card]) : [];
  return sessions.length > 1 ? [{ label: 'Archive all sessions in group…', hint: countOf(sessions.length), destructive: true, onPress: () => askToArchive(`Archive all ${countOf(sessions.length)} in this group?`, sessions) }] : [];
}
