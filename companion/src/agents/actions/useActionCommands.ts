// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';

import { useAgentRead } from '@/agents/api';
import { usePalette } from '@/palette/store';
import type { PaletteCommand } from '@/palette/commands';
import { whyNotStartable } from '@axiboard/shared/agents-actions-model';
import { runAgentAction } from './run';
import { currentSelection } from './selection';

/** The actions in the command palette, each with its agent beside it. */
export function useActionCommands(): PaletteCommand[] {
  const actions = useAgentRead('get-agent-actions', [null]);
  const rows = useAgentRead('get-agent-profiles', []);
  const open = usePalette((s) => s.open);
  // Read as the palette opens, before its field takes the focus.
  const selection = useMemo(() => (open ? currentSelection() : ''), [open]);
  if (!Array.isArray(actions.data) || !Array.isArray(rows.data)) return [];
  const agents = rows.data;
  return actions.data.flatMap((action): PaletteCommand[] => {
    const agent = agents.find((row) => row.id === action.profileId);
    if (!agent || whyNotStartable(agent)) return [];
    return [{ id: `agent-action:${action.id}`, label: `${action.name} · ${agent.name}`, group: 'Agents', run: () => runAgentAction(action, selection) }];
  });
}
