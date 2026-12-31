// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { actionBranch, useFormActions, useProjects } from '@/agents/actions/data';
import { Label } from '@/components/form';
import { fillAgentPrompt, type AgentAction } from '@axiboard/shared/agent-knowledge';
import { branchWords } from '@axiboard/shared/agents-actions-text';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { ActionChips } from './ActionChips';

/** The picked agent's actions in New session: one writes the first message, with the folder's branch. */
export function NewSessionActions({ agentId, projectId, projectPath, setPrompt }: { agentId: string | null; projectId?: string; projectPath?: string; setPrompt: (prompt: string) => void }) {
  const actions = useFormActions(agentId);
  const project = useProjects(!!actions.length).find((one) => one.id === projectId);
  if (!actions.length) return null;
  const pick = async (action: AgentAction) => {
    const path = projectPath ?? (project ? project.defaultCwd || project.root : '');
    const branch = action.prompt.includes('{{branch}}') ? await actionBranch(path, project) : '';
    setPrompt(fillAgentPrompt(action.prompt, { project: project?.name ?? shortProjectPath(path), branch: branchWords(branch) }));
  };
  return (
    <>
      <Label>Actions</Label>
      <ActionChips actions={actions} onPick={(action) => void pick(action)} />
    </>
  );
}
