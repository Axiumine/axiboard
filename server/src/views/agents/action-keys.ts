// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The key of an action of an agent: pressed after the prefix, as a terminal gets none of the desktop's key chords. It is
// kept with the other keys of this terminal (ui/commands.ts), which say what is taken.
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import { attempt } from '../../ui/attempt';
import { actionCommand, isActionCommand, SHORTCUTS, type Shortcuts } from '../../ui/commands';
import type { Preferences } from '../../ui/preferences';
import { askShortcut } from '../../ui/shortcuts-dialog';
import { ask } from './data';
import type { AgentDeps } from './list-actions';

/** The changes without the keys of the actions that `keep` refuses. */
function without(changes: Shortcuts, keep: (id: string) => boolean): Shortcuts {
  return Object.fromEntries(Object.entries(changes).filter(([id]) => !isActionCommand(id) || keep(id)));
}

export function dropActionKey(preferences: Preferences, actionId: string): void {
  preferences.set(
    SHORTCUTS,
    without(preferences.get(SHORTCUTS), (id) => id !== actionCommand(actionId)),
  );
}

export interface KeyAsked {
  readonly action: AgentAction;
  readonly prefixKey: string;
}

export async function setActionKey({ link, dialogs }: Pick<AgentDeps, 'link' | 'dialogs'>, preferences: Preferences, { action, prefixKey }: KeyAsked): Promise<void> {
  await attempt(dialogs, async () => {
    // The key of an action deleted elsewhere is let go, so that it can be given again.
    const there = new Set((await ask(link, 'get-agent-actions', null)).map((one) => actionCommand(one.id)));
    preferences.set(
      SHORTCUTS,
      without(preferences.get(SHORTCUTS), (id) => there.has(id)),
    );
    await askShortcut(dialogs, preferences, { id: actionCommand(action.id), prefixKey, title: action.name });
  });
}
