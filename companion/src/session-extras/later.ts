// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions set aside until later, as the computer keeps them.
import { useQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { runAction } from './run';

const KEY = ['sessions-later'];

/** `isOn` false with the switch in Features off, or with a computer too old to say. */
export function useSessionsLater() {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-sessions-later');
  const { data } = useQuery({ queryKey: KEY, queryFn: () => request('get-sessions-later'), enabled: online && supported });
  const isOn = supported && !!data?.isOn;
  return { isOn, bySession: (isOn && data?.bySession) || {} };
}

/** Sets a session aside, or brings it back with null. */
export async function setLater(sessionId: string, later: SetAsideDto | null): Promise<boolean> {
  const done = await runAction(request('set-session-later', [sessionId, later]));
  void queryClient.invalidateQueries({ queryKey: KEY });
  return done;
}
