// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { openHandOver, openUnattended } from '@/agents/routes';
import type { PaletteCommand } from '@/palette/commands';
import { useCapability } from '@/store/connection';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';

/** The palette's commands of the unattended work. */
export function useAwayCommands(): PaletteCommand[] {
  const canHandOver = useCapability('hand-over-tonight');
  const canSee = useCapability('get-unattended-state');
  return [...(canHandOver ? [{ id: 'agents:hand-over', label: `${AWAY_WORDS.handOver}…`, group: 'Agents', run: () => openHandOver() }] : []), ...(canSee ? [{ id: 'agents:unattended', label: AWAY_WORDS.away, group: 'Agents', run: openUnattended }] : [])];
}
