// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permissions a start gets, for a form to tell before it happens, and what it says of them where work with nobody at
// the computer is created. src/main/agents/launch-policy.ts decides them at the launch: test/schedule-bypass.test.js
// checks that the two agree.
import { AGENT_CLIS, agentLaunchOptions } from './agent-profile';
import type { AgentProfileRow } from './agent-profile';
import { PERMISSION_MODES } from './session-config';

type Options = Readonly<Record<string, unknown>>;

interface StartAsked {
  cli: string;
  agent: Pick<AgentProfileRow, 'cli' | 'model' | 'effort' | 'permissions'> | undefined;
  /** The options the session starts with, before the agent's. */
  options: Options;
  /** What a task chose of its own, which goes over the agent's. */
  own?: Options | undefined;
}

const MODES = ['permissionMode', 'codexSandbox', 'codexApproval'] as const;

function startPermissions({ cli, agent, options, own }: StartAsked): Options {
  const on = AGENT_CLIS.find((one) => one === cli);
  const agents = agent && on ? agentLaunchOptions(agent, on) : {};
  // A mode of the agent's puts away a bypass of the folder's.
  const putsAway = MODES.some((key) => agents[key] !== undefined) && { dangerouslySkipPermissions: false };
  return { ...options, ...putsAway, ...agents, ...own };
}

/** With no mode (null) the one of Claude Code's own settings holds, which is not known here: nothing is said of it. */
const ASKING: readonly unknown[] = ['default', 'acceptEdits', 'plan'];

/** Where another mode is chosen when it is the agent's. */
const AGENTS_MODE_HINT = "Choose another mode in the agent's permissions.";

/**
 * Claude in a mode that asks stops at the first question and waits: said before it happens, of the mode the session
 * really gets. null when there is nothing to say. `hint`: where another mode is chosen, when it is not the agent's.
 */
function askingModeNote(start: StartAsked, hint: string): string | null {
  const { cli, agent, own } = start;
  if (cli !== 'claude') return null;
  const isAgents = agent?.permissions.permissionMode !== undefined && own?.['permissionMode'] === undefined;
  const { permissionMode, dangerouslySkipPermissions } = startPermissions(start);
  const mode = PERMISSION_MODES.find(({ value }) => value === permissionMode);
  if (dangerouslySkipPermissions || !mode || !ASKING.includes(mode.value)) return null;
  const where = isAgents ? AGENTS_MODE_HINT : hint;
  return `Claude asks for permission here (${mode.label}). With nobody at the computer, the session waits for you. ${where}`;
}

export type { StartAsked };
export { startPermissions, askingModeNote, AGENTS_MODE_HINT };
