// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { SESSION_MEMORY_MS } from '@/processes/session-memory';
import { useProjectTree } from '@/projects/queries';
import { isLive } from '@/sessions/search-stop';
import { request, useCapability, useConnection } from '@/store/connection';
import { useQuotas } from '@/usage/useQuotas';
import { resourceStatus } from '@axiboard/shared/usage-chart';
import { countsLine } from './counts';

/** What the status bar says of the computer in use; the counts are null and the rest is empty while it is out of reach. */
export function useBarFigures() {
  const online = useConnection((s) => s.status.state === 'online');
  const running = useConnection((s) => Object.values(s.live).filter(isLive).length);
  const measures = useCapability('get-process-usage');
  // The archived sessions count too: the query of the Sessions list when it shows them (useListData), read once for both.
  const folders = useQuery({ queryKey: ['projects', 'all'], queryFn: () => request('get-projects', [true]), enabled: online });
  const tree = useProjectTree();
  // The Task Manager's query: one measurement serves both.
  const usage = useQuery({
    queryKey: ['process-usage'],
    queryFn: () => request('get-process-usage', [], { timeoutMs: 20000 }),
    enabled: online && measures,
    refetchInterval: SESSION_MEMORY_MS,
    meta: { quiet: true },
  });
  return {
    counts: online && folders.data ? countsLine({ running, folders: folders.data, projects: tree.data?.projects ?? [] }) : null,
    resources: resourceStatus(online ? usage.data : null),
    quotas: useQuotas(),
  };
}
