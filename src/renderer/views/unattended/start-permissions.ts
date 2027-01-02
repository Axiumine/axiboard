// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permissions a start gets, for a form to tell before it happens. src/main/agents/launch-policy.ts decides them at
// the launch: test/start-permissions.test.js checks that the two agree.
import { AGENT_CLIS, agentLaunchOptions } from '../../../../shared/src/agent-profile';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';

type Options = Readonly<Record<string, unknown>>;

export interface StartAsked {
  cli: string;
  agent: Pick<AgentProfileRow, 'cli' | 'model' | 'effort' | 'permissions'> | undefined;
  /** The options the session starts with, before the agent's. */
  options: Options;
  /** What a task chose of its own, which goes over the agent's. */
  own?: Options | undefined;
}

const MODES = ['permissionMode', 'codexSandbox', 'codexApproval'] as const;

export function startPermissions({ cli, agent, options, own }: StartAsked): Options {
  const on = AGENT_CLIS.find((one) => one === cli);
  const agents = agent && on ? agentLaunchOptions(agent, on) : {};
  // A mode of the agent's puts away a bypass of the folder's.
  const putsAway = MODES.some((key) => agents[key] !== undefined) && { dangerouslySkipPermissions: false };
  return { ...options, ...putsAway, ...agents, ...own };
}
