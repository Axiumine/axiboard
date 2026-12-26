// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useConnection } from '@/store/connection';
import { sessionTitle, type Folder } from './model';

function titleIn(folders: readonly Folder[], sessionId: string): string {
  for (const folder of folders) {
    const session = folder.sessions.find((s) => s.sessionId === sessionId);
    if (session) return sessionTitle(session);
  }
  return '';
}

/** The session's title, from the lists already read, for its window's caption; '' when they do not have it. */
export const titleOf = (sessionId: string): string => titleIn(queryClient.getQueryData<Folder[]>(['projects']) || [], sessionId);

/** The same, followed as it changes: the caption of a session's own window. */
export function useSessionTitle(sessionId: string | undefined): string | undefined {
  const online = useConnection((s) => s.status.state === 'online');
  const { data } = useQuery({
    queryKey: ['projects'],
    queryFn: () => request('get-projects', [false]),
    enabled: online && !!sessionId,
    select: (folders) => titleIn(folders, sessionId ?? ''),
  });
  return data || undefined;
}
