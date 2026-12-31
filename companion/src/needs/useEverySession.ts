// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { projectSessions, type Project } from '@/projects/model';
import type { Session } from '@/sessions/model';
import { request, useConnection } from '@/store/connection';

/** Every session the computer lists, in a project or not. */
export function useEverySession(): Session[] {
  const online = useConnection((s) => s.status.state === 'online');
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  return useMemo(() => (folders.data ?? []).flatMap((folder) => folder.sessions), [folders.data]);
}

/** The name of each session's project. */
export function useProjectNames(projects: readonly Project[]): ReadonlyMap<string, string> {
  return useMemo(() => new Map(projects.flatMap((project) => projectSessions(project).map((s) => [s.sessionId, project.name] as const))), [projects]);
}
