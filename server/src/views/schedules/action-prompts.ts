// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the agent picked, as the desktop's chips in the editor of a task: ctrl+o picks one, which writes its
// prompt. An action that works on selected text is not there: nothing is selected in a form.
import { fillAgentPrompt } from '@axiboard/shared/agent-knowledge';
import { branchWords } from '@axiboard/shared/agents-actions-text';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { ask, CHANGES } from '../agents/data';
import { agentToSave } from './agent';
import type { EditorData } from './editor-data';
import type { Draft } from './use-draft';

export function useActionPrompts(focused: boolean, data: EditorData, draft: Draft): KeyBinding[] {
  const { dialogs } = useShell();
  const agentId = agentToSave(data, draft.values) ?? '';
  const loaded = useLoaded(`schedule-actions:${agentId}`, async (link) => (agentId ? (await ask(link, 'get-agent-actions', agentId)).filter((action) => !action.prompt.includes('{{selection}}')) : []), CHANGES);
  const actions = loaded.data ?? [];
  const pick = async (): Promise<void> => {
    const id = await dialogs.pick({ title: 'Use an action as the prompt', choices: actions.map((one) => ({ id: one.id, title: plainText(one.name) })) });
    const action = actions.find((one) => one.id === id);
    // The branch a task will find is not known.
    if (action) draft.write({ prompt: fillAgentPrompt(action.prompt, { project: data.project?.name ?? shortProjectPath(String(data.cwd)), branch: branchWords('') }) });
  };
  return focused && actions.length ? [{ key: 'ctrl+o', label: 'actions', run: () => void pick() }] : [];
}
