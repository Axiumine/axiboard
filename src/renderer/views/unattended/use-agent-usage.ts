// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent used this week, with its limit; read again when the sessions of the agents change.
import { useCallback, useEffect, useState } from 'react';
import type { AgentUsage } from '../../../common/ipc/agents-unattended-api';
import { useIpcEvent } from '../../state/useIpcEvent';

const onChanged: typeof window.api.onAgentProfilesChanged = (callback) => window.api.onAgentProfilesChanged(callback);

export function useAgentUsage(id: string): { usage: AgentUsage | null; read: () => void } {
  const [read, setRead] = useState<{ id: string; usage: AgentUsage | null }>({ id, usage: null });
  const load = useCallback((): void => {
    window.api
      .getAgentUsage(id)
      .then((answer) => {
        setRead({ id, usage: 'error' in answer ? null : answer });
      })
      .catch(() => {});
  }, [id]);
  useEffect(load, [load]);
  useIpcEvent(onChanged, load);
  return { usage: read.id === id ? read.usage : null, read: load };
}
