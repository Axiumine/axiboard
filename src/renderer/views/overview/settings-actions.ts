// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets of local.sh and of the agents' setup: a session restarted, and the review of what changed.
import type { Action } from '../../../../shared/src/overview/types';
import { RESTART_QUESTION } from '../../../../shared/src/overview/widgets/preload';
import { restartSession } from '../../app/shell/restart-session';
import { confirmOnTarget } from '../../ui/overlay-target';
import { openAgentSetup } from '../agent-setup/open-changes';
import { Gone, type Handlers, type Run } from './action-run';
import { readSourcesAgain } from './use-sources';

async function isWorking(id: string): Promise<boolean> {
  const states = await window.api.getSessionStates();
  return !!states?.some(({ sessionId, busy, subagents }) => sessionId === id && (busy || subagents));
}

/** The question for one that works was asked at the press; here is for one that began to work since its row was drawn. */
async function restart({ id, busy }: Extract<Action, { op: 'restart-session' }>, { project, sources }: Run): Promise<void> {
  if (!busy && (await isWorking(id)) && !confirmOnTarget(RESTART_QUESTION)) return;
  const answer = await restartSession(id);
  if (!answer.ok) throw answer.isOver ? new Gone(answer.error) : new Error(answer.error);
  await readSourcesAgain(project.id, sources);
}

export const SETTINGS_ACTIONS = {
  'restart-session': restart,
  'open-agent-setup': (_, { project }) => {
    openAgentSetup(project.id);
  },
} satisfies Partial<Handlers>;
