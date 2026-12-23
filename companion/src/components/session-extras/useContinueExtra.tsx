// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…" in an agent session's menu.
import { useState } from 'react';

import type { SheetOption } from '@/components/Sheet';
import type { Session } from '@/sessions/model';
import { useCapability } from '@/store/connection';
import { ContinueDialog } from './ContinueDialog';

export function useContinueExtra(session: Session | null) {
  const supported = useCapability('continue-session');
  const [target, setTarget] = useState<string | null>(null);
  const options: SheetOption[] = session && supported && session.type !== 'terminal'
    ? [{ label: 'Continue in…', onPress: () => setTarget(session.sessionId) }]
    : [];
  return { options, dialog: target ? <ContinueDialog sessionId={target} onClose={() => setTarget(null)} /> : null };
}
