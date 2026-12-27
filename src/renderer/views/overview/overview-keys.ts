// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Session Overview (overview.ts).
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { outer, own, ovState } from './overview-state';

type Direction = 'left' | 'right' | 'up' | 'down';
type Target = Element | null;

const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const;

/** Whether the element is in a terminal. */
const inTerminal = (target: Target): boolean => !!target?.closest('.terminal-container');

/** Esc ends Maximize, when nothing else has a use for it. */
function onEscape(e: KeyboardEvent, target: Target, maximizedId: string | null): void {
  // A terminal keeps its Esc: the CLIs use it to interrupt.
  if (!maximizedId || inTerminal(target) || outer.isTextEditingTarget(target)) return;
  if (outer.openContextMenu()) return;
  if (target !== document.body && !present(ovState.root, 'page').contains(target)) return;
  e.preventDefault();
  e.stopPropagation();
  own.toggleOverviewMaximize(maximizedId);
}

/** Whether the key is one of the page's: Previous or Next session, or Cmd/Ctrl with another. */
function isPageKey(e: KeyboardEvent, step: number): boolean {
  return !!step || ((outer.platformIsMac() ? e.metaKey : e.ctrlKey) && !e.altKey);
}

/** Text fields keep Cmd+Arrows for their cursor; a terminal's own textarea does not. */
const typing = (target: Target): boolean => !!outer.isTextEditingTarget(target) && !target?.classList.contains('xterm-helper-textarea');

function take(e: KeyboardEvent): void {
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** Cmd/Ctrl+Arrows move between cards, Previous and Next session go through them in order, Esc ends Maximize. */
export function onOverviewKeydown(e: KeyboardEvent): void {
  if (!own.isSessionOverviewOpen()) return;
  const target = elementOf(e.target);
  const maximizedId = own.overviewMaximizedId();
  if (e.key === 'Escape') {
    onEscape(e, target, maximizedId);
    return;
  }
  const step = outer.sessionStep(e);
  if (!isPageKey(e, step) || typing(target)) return;
  if (step) {
    take(e);
    if (!maximizedId) own.cycleOverview(step);
    return;
  }
  const arrow = (ARROWS as Partial<Record<string, Direction>>)[e.key];
  if (!e.shiftKey && arrow) {
    take(e);
    if (!maximizedId) own.navigateOverview(arrow);
  }
}

const idOfCard = (card: HTMLElement): string => String(card.dataset.sessionId);

/** Whether a card offset by `dx`, `dy` is that way. */
function lies(direction: Direction, dx: number, dy: number): boolean {
  return { left: dx < -10, right: dx > 10, up: dy < -10, down: dy > 10 }[direction];
}

/** The nearest of `cards` from `current` that way. */
function nearest(cards: HTMLElement[], current: HTMLElement, direction: Direction): HTMLElement | null {
  const cur = current.getBoundingClientRect();
  const curX = cur.left + cur.width / 2;
  const curY = cur.top + cur.height / 2;
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const card of cards) {
    if (card === current) continue;
    const r = card.getBoundingClientRect();
    const dx = r.left + r.width / 2 - curX;
    const dy = r.top + r.height / 2 - curY;
    if (!lies(direction, dx, dy)) continue;
    const dist = direction === 'left' || direction === 'right' ? Math.abs(dy) * 3 + Math.abs(dx) : Math.abs(dx) * 3 + Math.abs(dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = card;
    }
  }
  return best;
}

/** Past the edge: the next page, on its first card going forward, its last going back. */
function pastEdge(root: HTMLElement, direction: Direction): void {
  const forward = direction === 'right' || direction === 'down';
  if (!own.turnOverviewPage(forward ? 1 : -1)) return;
  const onPage = [...root.querySelectorAll<HTMLElement>('.ov-card')];
  const next = onPage.at(forward ? 0 : -1);
  if (next) own.overviewFocus(idOfCard(next));
}

/** grid-view.ts navigateGrid, over the page's cards: the nearest card that way; past the edge, the next page. */
export function navigateOverview(direction: Direction): void {
  const root = present(ovState.root, 'page');
  const cards = [...root.querySelectorAll<HTMLElement>('.ov-card')];
  const first = cards.at(0);
  if (!first) return;
  const current = own.overviewCurrentCard();
  if (!current || !cards.includes(current)) {
    own.overviewFocus(idOfCard(first));
    return;
  }
  const best = nearest(cards, current, direction);
  if (best) own.overviewFocus(idOfCard(best));
  else pastEdge(root, direction);
}

export function cycleOverview(step: number): void {
  const ids = ovState.order;
  if (ids.length === 0) return;
  const index = ids.indexOf(own.overviewCurrentCard()?.dataset.sessionId || String(outer.app.activeSessionId));
  own.overviewFocus(index === -1 ? ids[0] : ids[(index + step + ids.length) % ids.length]);
}
