// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the actions read beside themselves: the projects a session can start in, the branch a {{branch}} says, and the
// actions offered where a prompt is written.

import { useQuery } from '@tanstack/react-query';

import { request, useCapability, useConnection } from '@/store/connection';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import type { Project } from '@axiboard/shared/remote/dto';
import type { FolderGitAnswer } from '@axiboard/shared/remote/dto-git';

/** The computer's projects, as New session reads them; `loaded` false until they are read. */
export function useProjectTree(on = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const tree = useQuery({ queryKey: ['project-tree'], queryFn: () => request('get-project-tree', [false]), enabled: online && on });
  return { projects: tree.data?.projects ?? NO_PROJECTS, loaded: !!tree.data, error: tree.data ? null : tree.error, reload: tree.refetch };
}

export const useProjects = (on = true): readonly Project[] => useProjectTree(on).projects;

const NO_PROJECTS: readonly Project[] = [];

/** Those a session can start in, by name. */
export const startProjects = (projects: readonly Project[]): Project[] => projects.filter((project) => project.status !== 'done').sort((a, b) => a.name.localeCompare(b.name));

export const targetOf = (project: Project): { projectPath: string; projectId: string } => ({ projectPath: project.defaultCwd || project.root, projectId: project.id });

async function branchOf(path: string): Promise<string> {
  try {
    const answer: FolderGitAnswer = await request('get-folder-git-status', [path]);
    return answer?.branch ?? '';
  } catch {
    return '';
  }
}

/** The branch of the folder the session starts in, else of the first attached one that is in a repository; '' for none. */
export async function actionBranch(projectPath: string, project: Project | undefined): Promise<string> {
  for (const path of [projectPath, ...(project?.folders ?? []).map((folder) => folder.path)]) {
    const branch = path ? await branchOf(path) : '';
    if (branch) return branch;
  }
  return '';
}

/** The actions a form offers for an agent: one that works on selected text is not there, as nothing is selected in a form. */
export function useFormActions(agentId: string | null): readonly AgentAction[] {
  const offered = useCapability('get-agent-actions');
  const online = useConnection((s) => s.status.state === 'online');
  // The key of agents/api.ts, so that a change of the actions reads them again.
  const read = useQuery({ queryKey: ['agent', 'get-agent-actions', agentId], queryFn: () => request('get-agent-actions', [agentId]), enabled: offered && online && !!agentId });
  return Array.isArray(read.data) ? read.data.filter((action) => !action.prompt.includes('{{selection}}')) : [];
}
