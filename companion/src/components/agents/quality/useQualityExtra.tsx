// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';

import { openReview } from '@/agents/routes';
import type { SheetOption } from '@/components/Sheet';
import type { Session } from '@/sessions/model';
import { useCapability } from '@/store/connection';

/** The row a session's menu takes: a review of its work. */
export function useQualityExtra(session: Session | null): { options: SheetOption[]; dialog: ReactNode } {
  const can = useCapability('ask-agent-review');
  const options = can && session && session.type !== 'terminal' ? [{ label: 'Ask a review of its work…', onPress: () => openReview(session.sessionId) }] : [];
  return { options, dialog: null };
}
