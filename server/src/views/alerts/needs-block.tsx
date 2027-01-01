// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you" kept in sight: its block on top of the side bar, and its count in the status line, which is there when the
// side bar is not. It draws nothing itself.
import type { FrontProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { useBlock, useChip } from '../../ui/waiting';
import { blockRows } from './model';
import { useEveryNeed } from './use-needs';

const countText = (count: number): string => `! ${count} ${count === 1 ? 'needs' : 'need'} you`;

export function NeedsBlock({ data }: FrontProps): null {
  const { navigation } = useShell();
  const { needs } = useEveryNeed(data.loading ? null : data.projects);
  useBlock(needs ? blockRows(needs) : []);
  useChip('needs', needs?.length ? countText(needs.length) : null, () => navigation.open('alerts.needs', {}));
  return null;
}
