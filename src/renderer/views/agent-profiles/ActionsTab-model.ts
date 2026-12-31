// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of an action: its prompt with the placeholders filled, and why some keys cannot be its shortcut.
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { COMMANDS, holderOf, type ShortcutChanges } from '../../../common/shortcuts/commands';
import { refusal, showKeys, usedByTerminal } from '../../../common/shortcuts/keys';

export interface KeysCheck {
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

export function checkKeys(keys: string, actionId: string | undefined, context: KeysContext): KeysCheck {
  if (!keys) return { refused: '', warning: '' };
  const shown = showKeys(keys, context.mac);
  const taken = takenBy(keys, actionId, context);
  const refused = refusal(keys, context.mac) ?? (taken ? `${shown} is already the shortcut of “${taken}”.` : '');
  const warning = !refused && usedByTerminal(keys) ? `In a terminal ${shown} goes to this action: Claude Code, Codex, OpenCode or the shell no longer get it.` : '';
  return { refused, warning };
}
