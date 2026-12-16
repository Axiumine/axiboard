// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { request, useConnection } from '@/store/connection';
import { launchIndex } from './launches';
import type { Session } from './model';

/** The computer's sessions by id, for the chips and links of the sessions started by sessions (launches.ts). */
export function useLaunchIndex(): Map<string, Session> {
  const online = useConnection((s) => s.status.state === 'online');
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  return useMemo(() => launchIndex(folders.data || []), [folders.data]);
}
