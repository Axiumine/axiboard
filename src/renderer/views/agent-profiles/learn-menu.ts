// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The row of a session's menu that asks what an agent can keep of it.
import { PICONS } from '../../ui/icons';
import { canLearn, openLearnDialog } from './learn-dialog';

/** The agent of a session is picked at first; one without an agent gets its pick in the dialog. */
export function learnMenuItems(session: { sessionId: string; type?: string | undefined; agentId?: string | null | undefined }): { label: string; icon: string; onClick: () => void }[] {
  // A plain terminal has no conversation.
  if (!canLearn() || session.type === 'terminal') return [];
  const { agentId } = session;
  const profile = agentId ? { profileId: agentId } : {};
  return [{ label: 'Learn from this session…', icon: PICONS.messages(14), onClick: () => openLearnDialog({ mode: 'session', sessionId: session.sessionId, ...profile }) }];
}
