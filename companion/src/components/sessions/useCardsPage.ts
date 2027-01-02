// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLayoutClass } from '@/layout/size';
import { useHasWholeCard } from '@/sessions/turn';
import { ON_COMPUTER } from '@/shell/words';

/**
 * Whether the sessions show as the desktop's Session Overview, cards with live
 * terminals, instead of the list: on a computer, and on a screen as wide as a
 * tablet's. A phone keeps the list, where a card would be a terminal too small to read.
 * A card enlarged in the project stays on show through a turn, which can leave the window narrow.
 */
export function useCardsPage(projectId: string): boolean {
  const layout = useLayoutClass();
  const whole = useHasWholeCard(projectId);
  return ON_COMPUTER || layout === 'expanded' || whole;
}
