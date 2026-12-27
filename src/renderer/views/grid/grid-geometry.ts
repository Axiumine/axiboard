// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Moving in the session grid by where the cards are on screen: project headings
// break the simple index math.

const toward = (direction: string, dx: number, dy: number): boolean =>
  (direction === 'left' && dx < -10) || (direction === 'right' && dx > 10)
  || (direction === 'up' && dy < -10) || (direction === 'down' && dy > 10);

/** For left/right prefer the same row (small dy), for up/down the same column (small dx). */
function distance(direction: string, dx: number, dy: number): number {
  if (direction === 'left' || direction === 'right') return Math.abs(dy) * 3 + Math.abs(dx);
  return Math.abs(dx) * 3 + Math.abs(dy);
}

function centre(card: HTMLElement): { x: number; y: number } {
  const r = card.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** The card nearest to `from` in a direction (left, right, up, down), or null. */
export function nearestCard(cards: readonly HTMLElement[], from: HTMLElement, direction: string): HTMLElement | null {
  const origin = centre(from);
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const card of cards) {
    if (card === from) continue;
    const at = centre(card);
    const dx = at.x - origin.x;
    const dy = at.y - origin.y;
    if (!toward(direction, dx, dy)) continue;
    const dist = distance(direction, dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = card;
    }
  }
  return best;
}
