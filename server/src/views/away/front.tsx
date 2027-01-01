// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// From anywhere: "Hand over tonight" and "While you are away" in the palette, and the mark in the status line while the
// night has left branches to review.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { useCommands } from '../../ui/command-registry';
import type { FrontProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { useChip } from '../../ui/waiting';
import { request } from '../agents/data';

export function AwayFront({ target }: Pick<FrontProps, 'target'>): null {
  const { navigation } = useShell();
  // A refusal is no state: it is thrown, and never drawn as one.
  const state = useLoaded('away-mark', (link) => request(link, 'get-unattended-state'), ['unattended-changed']);
  const night = state.data ? state.data.night : [];
  const review = night.filter((item) => item.status === 'review').length;
  const open = (): void => navigation.open('away.main', {});
  const { projectId } = target;
  useChip('away', review ? `${review} to review` : null, open);
  useCommands([
    { id: 'away', label: AWAY_WORDS.away, group: 'Agent', run: open },
    { id: 'hand-over', label: `${AWAY_WORDS.handOver}…`, group: 'Agent', run: () => navigation.open('away.hand-over', projectId ? { projectId } : {}) },
  ]);
  return null;
}
