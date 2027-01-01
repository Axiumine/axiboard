// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The picked agent's actions in "New session", as the desktop's chips there: one writes the first message. An action
// that works on selected text is not offered, as nothing is selected in a form.
import { fillAgentPrompt } from '@axiboard/shared/agent-knowledge';
import { branchWords } from '@axiboard/shared/agents-actions-text';
import type { Project } from '@axiboard/shared/remote/dto';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { useBranches } from '../../ui/branches';
import { useLoaded } from '../../ui/hooks';
import type { Field } from '../../ui/kit';
import { ask, CHANGES } from '../agents/data';
import type { Place } from './new-model';

export interface Writing {
  /** The choice of an action; none for an agent with no action. */
  readonly field: Field | null;
  /** The id of the first message's field: each action has its own, so that what was written without one stays. */
  readonly id: string;
  /** What the picked action writes. */
  readonly written: string | undefined;
}

interface Asked {
  readonly agentId: string;
  /** The action picked, by its id. */
  readonly picked: string;
  readonly place: Place;
  readonly projects: readonly Project[];
}

/** The branch of the first folder that is in a repository: a project's own folder is in none. */
function useBranch(folders: readonly string[]): string {
  const branches = useBranches(folders);
  return folders.map((folder) => branches[folder]).find(Boolean) ?? '';
}

export function useFirstMessage({ agentId, picked, place, projects }: Asked): Writing {
  const loaded = useLoaded(`form-actions:${agentId}`, async (link) => (agentId ? (await ask(link, 'get-agent-actions', agentId)).filter((action) => !action.prompt.includes('{{selection}}')) : []), CHANGES);
  const actions = loaded.data ?? [];
  const action = actions.find((one) => one.id === picked);
  const project = projects.find((one) => one.id === place.projectId);
  const attached = project?.folders ?? [];
  // Folders are asked for their branch only where an action says one.
  const asked = actions.some((one) => one.prompt.includes('{{branch}}')) ? [place.projectPath, ...attached.map(({ path }) => path)] : [];
  const branch = useBranch(asked);
  const written = action && fillAgentPrompt(action.prompt, { project: project ? project.name : shortProjectPath(place.projectPath), branch: branchWords(branch) });
  const choices = [{ id: '', title: 'None' }, ...actions.map(({ id, name }) => ({ id, title: name }))];
  const field: Field | null = actions.length ? { kind: 'choice', id: `action:${agentId}`, label: 'Actions', value: action ? action.id : '', choices, help: 'One writes the first message' } : null;
  return { field, id: action ? `prompt:${action.id}` : 'prompt', written };
}
