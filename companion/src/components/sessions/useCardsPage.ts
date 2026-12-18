// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLayoutClass } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';

/**
 * Whether the sessions show as the desktop's Session Overview, cards with live
 * terminals, instead of the list: on a computer, and on a screen as wide as a
 * tablet's. A phone keeps the list, where a card would be a terminal too small to read.
 */
export function useCardsPage(): boolean {
  const layout = useLayoutClass();
  return ON_COMPUTER || layout === 'expanded';
}
