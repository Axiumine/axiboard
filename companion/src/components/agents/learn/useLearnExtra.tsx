// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';

import { openLearn } from '@/agents/routes';
import type { SheetOption } from '@/components/Sheet';
import type { Session } from '@/sessions/model';
import { useCapability } from '@/store/connection';

/** The row of a session's menu that asks what an agent can keep of it. It opens a page, so no dialog. */
export function useLearnExtra(session: Session | null): { options: SheetOption[]; dialog: ReactNode } {
  const supported = useCapability('prepare-agent-learn');
  // A plain terminal has no conversation.
  if (!supported || !session || session.type === 'terminal') return { options: [], dialog: null };
  const { sessionId, agentId } = session;
  return { options: [{ label: 'Learn from this session…', onPress: () => openLearn({ mode: 'session', sessionId, profileId: agentId }) }], dialog: null };
}
