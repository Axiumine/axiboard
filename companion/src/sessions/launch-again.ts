// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { request, useCapability, useConnection } from '@/store/connection';
import type { SessionLaunchDto } from '@axiboard/shared/remote/dto-session-extras';

/**
 * What a session that wrote no conversation was started with, while `wanted`: it can start again with that. Null for one
 * the computer kept nothing of, and with a computer too old to say.
 */
export function useSessionLaunch(sessionId: string, wanted: boolean): SessionLaunchDto | null {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-session-launch');
  // It goes as soon as the session has a conversation, and no event says so.
  return useQuery({ queryKey: ['session-launch', sessionId], queryFn: () => request('get-session-launch', [sessionId]), enabled: online && supported && wanted, staleTime: 0 }).data ?? null;
}
