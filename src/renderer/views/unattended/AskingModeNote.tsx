// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on work with nobody at the computer, where it is created: Claude in a mode that asks stops at the first question
// and waits. It follows the mode the session really gets: the agent's when it has one, else the folder's or the task's.
import type { ReactElement } from 'react';
import { PERMISSION_MODES } from '../../../../shared/src/session-config';
import { startPermissions, type StartAsked } from './start-permissions';

/** With no mode (null) the one of Claude Code's own settings holds, which is not known here: nothing is said of it. */
const ASKING: readonly unknown[] = ['default', 'acceptEdits', 'plan'];

interface AskingModeNoteProps extends StartAsked {
  /** Where another mode is chosen, when it is not the agent's. */
  hint: string;
}

export function AskingModeNote({ hint, ...start }: Readonly<AskingModeNoteProps>): ReactElement | null {
  const { cli, agent, own } = start;
  if (cli !== 'claude') return null;
  const isAgents = agent?.permissions.permissionMode !== undefined && own?.permissionMode === undefined;
  const { permissionMode, dangerouslySkipPermissions } = startPermissions(start);
  const mode = PERMISSION_MODES.find(({ value }) => value === permissionMode);
  if (dangerouslySkipPermissions || !mode || !ASKING.includes(mode.value)) return null;
  return (
    <div className="settings-notice asking-mode">
      Claude asks for permission here ({mode.label}). With nobody at the computer, the session waits for you. {isAgents ? "Choose another mode in the agent's permissions." : hint}
    </div>
  );
}
