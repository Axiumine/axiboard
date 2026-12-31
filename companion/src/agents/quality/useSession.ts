// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { Session } from '@/sessions/model';
import { request, useConnection } from '@/store/connection';

/** A session of the lists by its id; undefined until they are read. */
export function useSessionById(sessionId: string): Session | undefined {
  const online = useConnection((s) => s.status.state === 'online');
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  return (projects.data || []).flatMap((folder) => folder.sessions).find((session) => session.sessionId === sessionId);
}
