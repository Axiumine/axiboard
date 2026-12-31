// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running an action: its placeholders are filled, then "New session" opens with the agent and the prompt.
import { fillAgentPrompt, type AgentAction, type AgentPromptValues } from '@axiboard/shared/agent-knowledge';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Dialogs, Navigation } from './contract';

interface Asked {
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly projects: readonly Project[];
}

/** A terminal has no selection and no folder yet: what the prompt needs is asked. null when the user leaves. */
async function valuesFor(prompt: string, { dialogs }: Asked, project: Project | undefined): Promise<AgentPromptValues | null> {
  const values: AgentPromptValues = { project: project?.name ?? '' };
  for (const name of ['selection', 'branch'] as const) {
    if (!prompt.includes(`{{${name}}}`)) continue;
    const typed = await dialogs.prompt({ title: name === 'branch' ? 'Which branch?' : 'The text it is about', multiline: name === 'selection' });
    if (typed === null) return null;
    values[name] = typed;
  }
  return values;
}

export async function runAction(asked: Asked, action: Pick<AgentAction, 'profileId' | 'prompt'>): Promise<void> {
  let project: Project | undefined;
  if (action.prompt.includes('{{project}}')) {
    const open = asked.projects.filter((one) => one.status !== 'done');
    const picked = await asked.dialogs.pick({ title: 'In which project?', choices: open.map((one) => ({ id: one.id, title: one.name })) });
    project = open.find((one) => one.id === picked);
    if (!project) return;
  }
  const values = await valuesFor(action.prompt, asked, project);
  if (!values) return;
  asked.navigation.open('sessions.new', { ...(project ? { projectId: project.id } : {}), focusOn: { agent: action.profileId, prompt: fillAgentPrompt(action.prompt, values) } });
}
