// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions in the command palette, each with its agent beside it.
import { showKeys } from '../../../common/shortcuts/keys';
import { platformIsMac } from '../../terminal/platform';
import type { PaletteCommand } from '../palette/palette-commands';
import { whyNotStartable } from './agent-actions';
import { currentSelection, runAgentAction } from './ActionsTab-run';
import { allAgentActions } from './actions-store';
import { agentsData } from './agents-view-state';

/** Called as the palette opens: the selection is read now, before its field takes the focus. */
export function agentActionCommands(): PaletteCommand[] {
  const selection = currentSelection();
  const { rows } = agentsData.get();
  return allAgentActions.get().flatMap((action): PaletteCommand[] => {
    const agent = rows.find((row) => row.id === action.profileId);
    if (!agent || whyNotStartable(agent)) return [];
    const run = (): void => runAgentAction(action, { selection });
    return [{ id: `agent-action:${action.id}`, label: `${action.name} · ${agent.name}`, group: 'Agents', keys: showKeys(action.shortcut || null, platformIsMac()), run }];
  });
}
