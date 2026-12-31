// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session can start with an agent, and why some keys cannot be the shortcut of an action.
//
// Shared with the phone app: no DOM, no Node.

import { COMMANDS, holderOf } from './agents-actions-commands';
import type { ShortcutChanges } from './agents-actions-commands';
import { refusal, showKeys, usedByTerminal } from './agents-actions-keys';
import type { AgentAction } from './agent-knowledge';
import type { AgentProfileRow } from './agent-profile';

type Startable = Pick<AgentProfileRow, 'id' | 'cli' | 'status' | 'approved'>;

/** Why a session cannot start with it, or '' when it can. */
function whyNotStartable(agent: Pick<Startable, 'status' | 'approved'>): string {
  if (agent.status === 'archived') return 'This agent is archived.';
  return agent.approved ? '' : 'Approve this agent before its first session.';
}

interface KeysCheck {
  /** Why the keys cannot be saved, or ''. */
  refused: string;
  /** What saving them costs, or ''. */
  warning: string;
}

interface KeysContext {
  changes: ShortcutChanges;
  actions: readonly AgentAction[];
  mac: boolean;
}

/** The app's command or the other action that has these keys. */
function takenBy(keys: string, actionId: string | undefined, { changes, actions, mac }: KeysContext): string {
  const holder = holderOf(keys, changes, mac);
  const command = COMMANDS.find(({ id }) => id === holder);
  if (command) return command.label;
  return actions.find((action) => action.id !== actionId && action.shortcut === keys)?.name ?? '';
}

function checkKeys(keys: string, actionId: string | undefined, context: KeysContext): KeysCheck {
  if (!keys) return { refused: '', warning: '' };
  const shown = showKeys(keys, context.mac);
  const taken = takenBy(keys, actionId, context);
  const refused = refusal(keys, context.mac) ?? (taken ? `${shown} is already the shortcut of “${taken}”.` : '');
  const warning = !refused && usedByTerminal(keys) ? `In a terminal ${shown} goes to this action: Claude Code, Codex, OpenCode or the shell no longer get it.` : '';
  return { refused, warning };
}

export type { Startable, KeysCheck };

export { whyNotStartable, checkKeys };
