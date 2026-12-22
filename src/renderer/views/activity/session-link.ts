// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way into the session of an action, in a list across sessions: its timeline when the list of sessions holds it, its
// conversation when it does not (older than the period, or past the hundred).
import type { ActivitySession } from '../../../../shared/src/activity-types';
import type { ActionRowProps } from './ActionRow';
import { openConversation } from './openers';

export function sessionLink(
  { sessionId, title }: Readonly<{ sessionId: string; title: string }>, sessions: readonly ActivitySession[], onOpenSession: (sessionId: string) => void,
): NonNullable<ActionRowProps['session']> {
  const isListed = sessions.some(one => one.sessionId === sessionId);
  return { title, onOpen: () => (isListed ? onOpenSession(sessionId) : openConversation(sessionId, title)) };
}
