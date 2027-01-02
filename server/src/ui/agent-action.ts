// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running an action: its placeholders are filled, then "New session" opens with the agent and the prompt; an action
// that asks opens Ask with its prompt as the question.
import { fillAgentPrompt, type AgentAction, type AgentPromptValues } from '@axiboard/shared/agent-knowledge';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Dialogs, Navigation, ViewTarget } from './contract';

interface Asked {
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly projects: readonly Project[];
  /** Where the user is: its project is taken without asking, and a question is about its session. */
  readonly here?: ViewTarget;
}

/** What is asked for each of the two. */
const ASKED = {
  selection: { title: 'The text it is about', label: 'What {{selection}} stands for in its prompt' },
  branch: { title: 'Which branch?', label: 'A branch name, such as feature/my-change' },
};

/** A terminal has no selection and no folder yet: what the prompt needs is asked. null when the user leaves. */
async function valuesFor(prompt: string, { dialogs }: Asked, project: Project | undefined): Promise<AgentPromptValues | null> {
  const values: AgentPromptValues = { project: project?.name ?? '' };
  for (const name of ['selection', 'branch'] as const) {
    if (!prompt.includes(`{{${name}}}`)) continue;
    const typed = await dialogs.prompt({ ...ASKED[name], verb: 'set', multiline: name === 'selection' });
    if (typed === null) return null;
    values[name] = typed;
  }
  return values;
}

/** The project the user is in, else the one picked when the prompt names one; null when the user leaves. */
async function projectFor({ dialogs, projects, here = {} }: Asked, prompt: string): Promise<{ readonly project: Project | undefined } | null> {
  const open = projects.filter((one) => one.status !== 'done');
  const near = open.find((one) => one.id === here.projectId);
  if (near || !prompt.includes('{{project}}')) return { project: near };
  const picked = await dialogs.pick({ title: 'In which project?', choices: open.map((one) => ({ id: one.id, title: one.name })) });
  const project = open.find((one) => one.id === picked);
  return project ? { project } : null;
}

const inProject = (project: Project | undefined): ViewTarget => (project ? { projectId: project.id } : {});

/** As on the desktop with nothing selected: Ask reads the session in front, and writes the question of the action. */
function openAsk({ navigation, here = {} }: Asked, action: Pick<AgentAction, 'id' | 'profileId'>, project: Project | undefined): void {
  const from = here.sessionId;
  navigation.open('agents.ask', { ...inProject(project), focusOn: { agent: action.profileId, action: action.id, ...(from === undefined ? {} : { from }) } });
}

export async function runAction(asked: Asked, action: Pick<AgentAction, 'id' | 'profileId' | 'prompt' | 'opens'>): Promise<void> {
  const found = await projectFor(asked, action.prompt);
  if (!found) return;
  const { project } = found;
  if (action.opens === 'ask') {
    openAsk(asked, action, project);
    return;
  }
  const values = await valuesFor(action.prompt, asked, project);
  if (!values) return;
  asked.navigation.open('sessions.new', { ...inProject(project), focusOn: { agent: action.profileId, prompt: fillAgentPrompt(action.prompt, values) } });
}
