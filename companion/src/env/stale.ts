// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// After a local.sh is saved from here: the running sessions that load it keep
// the environment they started with. The computer tells which (the `restart`
// source of the Overview), and is asked again. An older one does not: for it
// they are kept here, only which sessions, never what the file says.
import { create } from 'zustand';

import { readKnownSources } from '@/overview/queries';
import { projectSessions, type Project } from '@/projects/model';
import { queryClient } from '@/remote/query';
import { isLive } from '@/sessions/search-stop';
import { useConnection } from '@/store/connection';

/** The sessions to restart, by project. */
export const useStaleSessions = create<{ byProject: Record<string, string[]> }>(() => ({ byProject: {} }));

export function forgetStale(sessionId: string) {
  useStaleSessions.setState((s) => ({
    byProject: Object.fromEntries(Object.entries(s.byProject).map(([id, sessions]) => [id, sessions.filter((x) => x !== sessionId)])),
  }));
}

/** The file at `relativePath` of `root` was saved: when it is a local.sh, remember the running sessions that load it. */
export function markStaleSessions(root: string, relativePath: string): void {
  if (!/(^|[\\/])local(\.env)?\.sh$/.test(relativePath)) return;
  const dir = [root, ...relativePath.split(/[\\/]/).slice(0, -1)].join('/');
  const { live } = useConnection.getState();
  const projects = queryClient.getQueryData<{ projects: Project[] }>(['project-tree'])?.projects || [];
  for (const project of projects) {
    if (project.root !== dir && !project.folders.some((f) => f.path === dir)) continue;
    void readKnownSources(project.id, ['restart', 'env']);
    // Every session of the project loads the project folder's file. A terminal would lose its shell, and
    // OpenCode's tools run in its shared service, which a restart of the session leaves as it is.
    const stale = projectSessions(project)
      .filter((s) => isLive(live[s.sessionId]) && s.type !== 'terminal' && s.runtime !== 'terminal' && s.runtime !== 'opencode')
      .filter((s) => dir === project.root || s.projectPath === dir || s.projectPath.startsWith(`${dir}/`) || s.projectPath.startsWith(`${dir}\\`))
      .map((s) => s.sessionId);
    useStaleSessions.setState((s) => ({ byProject: { ...s.byProject, [project.id]: [...new Set([...(s.byProject[project.id] || []), ...stale])] } }));
  }
}
