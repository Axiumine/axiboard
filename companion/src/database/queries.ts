// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { CompactResult, DatabaseState, OldDataDeleted, OldDataPart, ProjectDataState } from '@axiboard/shared/maintenance-types';

// The room the computer's database takes, and a project's old data in it (remote-maintenance.ts). Every query starts with
// ['database']: the computer's database-changed event (store/connection) reads them again.

/** The computer does this work after what it is indexing, and it can take a while on a large database. */
const WORK_TIMEOUT_MS = 10 * 60_000;

/** Whether the computer can say it (a desktop older than this cannot). */
export function useDatabaseSupported(): boolean {
  return useCapability('get-project-data');
}

function useReading(): boolean {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useDatabaseSupported();
  return online && supported;
}

export function useDatabaseSpace() {
  const reading = useReading();
  return useQuery({ queryKey: ['database', 'space'], queryFn: () => act<DatabaseState>('get-database-space', []), enabled: reading });
}

/** What the database has of a project, and what of it is from before a day, when one is given. */
export function useProjectData(projectId: string, day: string | null) {
  const reading = useReading();
  return useQuery({
    queryKey: ['database', 'project', projectId, day],
    queryFn: () => act<ProjectDataState>('get-project-data', day === null ? [projectId] : [projectId, day]),
    enabled: reading,
  });
}

/** The size before and after; the computer's refusal is thrown. */
export async function compactDatabase(): Promise<CompactResult> {
  try {
    return await act<CompactResult>('compact-database', [], { timeoutMs: WORK_TIMEOUT_MS });
  } finally {
    void queryClient.invalidateQueries({ queryKey: ['database'] });
  }
}

export async function deleteOldData(projectId: string, day: string, parts: readonly OldDataPart[]): Promise<OldDataDeleted> {
  try {
    return await act<OldDataDeleted>('delete-old-project-data', [projectId, day, [...parts]], { timeoutMs: WORK_TIMEOUT_MS });
  } finally {
    void queryClient.invalidateQueries({ queryKey: ['database'] });
  }
}
