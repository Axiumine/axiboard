// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ways into Learn from what is in front, in the palette: a finished phase of the project, and the memory and skills
// of the agent whose page is open. A session's is in its menu (session-agent-menu.ts). It draws nothing.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { useCommands } from '../../ui/command-registry';
import type { FrontProps, ViewTarget } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import type { Command } from '../../ui/palette-model';
import { plainText } from '../../ui/plain-text';
import { accepted, attempt } from '../../ui/attempt';
import { ask, CHANGES } from './data';

const GROUP = 'Learn';

function useOpen() {
  const { navigation } = useShell();
  return (focusOn: Readonly<Record<string, string>>): void => navigation.open('agents.learn', { focusOn });
}

/** A finished phase of the project in front, picked; its lessons are then asked for. */
function usePhaseCommands({ projectId }: ViewTarget, open: (focusOn: Record<string, string>) => void): Command[] {
  const { link, dialogs } = useShell();
  if (!projectId) return [];
  const pick = async (): Promise<void> => {
    await attempt(dialogs, async () => {
      const { plan } = accepted(await link.request('get-project-plan', projectId));
      const done = plan.phases.flatMap(({ id, title, done: finished, archivedAt }) => (id && (finished || archivedAt) ? [{ id, title: plainText(title) }] : []));
      if (!done.length) {
        dialogs.notice('No phase of this project is done yet.');
        return;
      }
      const picked = await dialogs.pick({ title: 'Draw the lessons of', choices: done });
      for (const phase of done.filter((one) => one.id === picked)) open({ mode: 'lessons', projectId, phaseId: phase.id, phaseTitle: phase.title });
    });
  };
  return [{ id: 'learn-lessons', label: 'Draw the lessons of a finished phase…', group: GROUP, run: () => void pick() }];
}

function useAgentCommands({ focusOn }: ViewTarget, open: (focusOn: Record<string, string>) => void): Command[] {
  const id = focusOn?.['id'];
  // The front is there on every page: the agents are read only where the page in front may be one's.
  const agents = useLoaded(`learn-front:${String(id)}`, async (link): Promise<AgentProfileRow[]> => (id ? await ask(link, 'get-agent-profiles') : []), CHANGES);
  const agent = agents.data?.find((one) => one.id === id);
  if (!agent) return [];
  const profileId = agent.id;
  const name = plainText(agent.name);
  return [
    { id: 'learn-memory', label: `From a session, for ${name}…`, group: GROUP, run: () => open({ mode: 'session', profileId }) },
    { id: 'learn-skill', label: `A skill out of a session, for ${name}…`, group: GROUP, run: () => open({ mode: 'session', what: 'skill', profileId }) },
    { id: 'tidy-memory', label: `Tidy up the memory of ${name}…`, group: GROUP, run: () => open({ mode: 'tidy', profileId }) },
  ];
}

export function LearnFront({ target }: FrontProps): null {
  const { link } = useShell();
  const open = useOpen();
  const phases = usePhaseCommands(target, open);
  const agents = useAgentCommands(target, open);
  useCommands(link.has('prepare-agent-learn') ? [...phases, ...agents] : []);
  return null;
}
