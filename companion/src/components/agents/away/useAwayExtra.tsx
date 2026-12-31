// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';

import { useSendBack } from '@/agents/away/send-back';
import type { SheetOption } from '@/components/Sheet';
import type { Session } from '@/sessions/model';

/** The rows it adds to a session's menu: "Send back to <agent>" when its pull request has failed checks. */
export function useAwayExtra(session: Session | null): { options: SheetOption[]; dialog: ReactNode } {
  const back = useSendBack(session?.sessionId ?? '');
  return { options: back ? [{ label: `Send back to ${back.agentName}`, hint: `#${back.number}`, disabled: back.sending, onPress: back.send }] : [], dialog: null };
}
