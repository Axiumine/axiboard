// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shortcuts of the actions. They are heard before the terminal and the page, and a command of the app with the same
// keys wins.
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { keysOf } from '../../../common/shortcuts/keys';
import { registerKeys } from '../../app/keymap/keymap';
import { commandOf, DIALOGS } from '../../app/shortcuts/bindings';
import { runAgentAction } from './ActionsTab-run';
import { allAgentActions } from './actions-store';

function actionOf(event: KeyboardEvent): AgentAction | undefined {
  // Most presses are typing: F keys aside, a shortcut holds more than Shift.
  if (!(event.metaKey || event.ctrlKey || event.altKey || /^F\d/.test(event.key))) return undefined;
  const keys = keysOf(event);
  return keys ? allAgentActions.get().find((action) => action.shortcut === keys) : undefined;
}

function hear(event: KeyboardEvent): boolean {
  const action = actionOf(event);
  if (!action || commandOf(event) || document.querySelector(DIALOGS)) return false;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) runAgentAction(action);
  return true;
}

export function installActionShortcuts(): void {
  // After the recorder of Settings (priority -1), which takes every press while it listens.
  registerKeys({ id: 'agent-actions', target: 'window', phase: 'capture', windows: 'both', handler: hear });
}
