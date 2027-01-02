// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on work with nobody at the computer, where it is created: Claude in a mode that asks stops at the first question
// and waits. It follows the mode the session really gets: the agent's when it has one, else the folder's or the task's.
import type { ReactElement } from 'react';
import { agentLaunchOptions } from '../../../../shared/src/agent-profile';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { PERMISSION_MODES } from '../../../../shared/src/session-config';

/** With no mode (null) the one of Claude Code's own settings holds, which is not known here: nothing is said of it. */
const ASKING: readonly unknown[] = ['default', 'acceptEdits', 'plan'];

interface AskingModeNoteProps {
  cli: string;
  agent: AgentProfileRow | undefined;
  /** The options the session starts with, before the agent's. */
  options: Readonly<Record<string, unknown>>;
  /** Where another mode is chosen, when it is not the agent's. */
  hint: string;
}

export function AskingModeNote({ cli, agent, options, hint }: Readonly<AskingModeNoteProps>): ReactElement | null {
  if (cli !== 'claude') return null;
  const agents: Record<string, unknown> = agent ? agentLaunchOptions(agent, 'claude') : {};
  const isAgents = agents.permissionMode !== undefined;
  // As in src/main/agents/launch-policy.ts: a mode of the agent's puts away a bypass of the folder's.
  const { permissionMode, dangerouslySkipPermissions }: Record<string, unknown> = { ...options, ...(isAgents && { dangerouslySkipPermissions: false }), ...agents };
  const mode = PERMISSION_MODES.find(({ value }) => value === permissionMode);
  if (dangerouslySkipPermissions || !mode || !ASKING.includes(mode.value)) return null;
  return (
    <div className="settings-notice asking-mode">
      Claude asks for permission here ({mode.label}). With nobody at the computer, the session waits for you. {isAgents ? "Choose another mode in the agent's permissions." : hint}
    </div>
  );
}
