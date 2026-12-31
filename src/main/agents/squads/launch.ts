// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A squad of agents from "New squad…", beside the presets (common/squad-presets.ts): it starts one session, which leads
// the squad and starts the members when their part is due.

import { AGENT_CLIS } from '../../../../shared/src/agent-profile';
import { fieldsOf } from '../../../common/unknown-values';
import type { SquadMember, SquadRequest } from '../../squad-launch';
import { squadPrompt } from './for-sessions';
import type { AgentSquads } from './service';

const LEAD = 'lead';

/** The session to start, or null when `presetId` is none of these squads. Throws, with a sentence for the user, without a goal. */
export function leadPlan(squads: Pick<AgentSquads, 'state'>, { presetId, goal, clis }: SquadRequest): SquadMember[] | null {
  const { squads: rows, leadCli } = squads.state();
  const squad = rows.find(({ id, problem }) => id === presetId && problem === '');
  if (!squad) return null;
  if (typeof goal !== 'string' || !goal.trim()) throw new Error('Write the goal of the squad.');
  const chosen = AGENT_CLIS.find((cli) => cli === fieldsOf(clis)[LEAD]);
  return [{ name: LEAD, role: LEAD, runtime: chosen ?? leadCli, initialPrompt: squadPrompt(squad.id, goal.trim()) }];
}

/** The squads as a device's "New squad…" lists them: each as a preset whose only session is the lead, and what each is. */
export function squadsAsPresets(squads: Pick<AgentSquads, 'state'>) {
  const { squads: rows, leadCli } = squads.state();
  const offered = rows.filter(({ problem }) => problem === '');
  return {
    presets: Object.fromEntries(offered.map(({ id }) => [id, [{ name: LEAD, role: LEAD, cli: leadCli }]])),
    squads: offered.map(({ id, name, purpose, sessions }) => ({ id, name, purpose, sessions })),
  };
}
