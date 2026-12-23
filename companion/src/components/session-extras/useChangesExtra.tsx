// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Changes it made" in a session's menu, for one that changed something in Axiboard with its tools.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { SheetOption } from '@/components/Sheet';
import { sessionTitle, type Session } from '@/sessions/model';
import { request, useCapability, useConnection } from '@/store/connection';
import { ChangesDialog } from './ChangesDialog';

export function useChangesExtra(session: Session | null) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-changed-sessions');
  const changed = useQuery({ queryKey: ['session-changes'], queryFn: () => request('get-changed-sessions'), enabled: online && supported });
  const [shown, setShown] = useState<{ id: string; title: string } | null>(null);
  const options: SheetOption[] = [];
  if (session && supported && changed.data?.includes(session.sessionId)) {
    options.push({ label: 'Changes it made', onPress: () => setShown({ id: session.sessionId, title: sessionTitle(session) }) });
  }
  return { options, dialog: shown ? <ChangesDialog sessionId={shown.id} title={shown.title} onClose={() => setShown(null)} /> : null };
}
