// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cards dragged with the mouse, a pen or a finger: a copy follows the pointer, and where it is let go is where it goes.
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Drop } from './board-moves';

export interface Dragging {
  id: string;
  over: Drop | null;
}

const STARTS_AT = 6;

function dropAt(page: Document, x: number, y: number): Drop | null {
  const under = page.elementFromPoint(x, y);
  const column = under?.closest<HTMLElement>('[data-wbd-col]');
  if (!column) return null;
  // Before the first card whose middle is below the pointer.
  const cards = [...column.querySelectorAll<HTMLElement>('[data-wbd-card]')];
  const below = cards.find((card) => y < card.getBoundingClientRect().top + card.offsetHeight / 2);
  return { column: column.dataset['wbdCol'] ?? '', before: below?.dataset['wbdCard'] ?? null };
}

function ghostOf(card: HTMLElement): HTMLElement {
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.classList.add('wbd-ghost');
  ghost.removeAttribute('data-wbd-card');
  ghost.style.width = `${card.offsetWidth}px`;
  card.ownerDocument.body.append(ghost);
  return ghost;
}

export function useCardDrag(onDrop: (id: string, drop: Drop) => void) {
  const [dragging, setDragging] = useState<Dragging | null>(null);
  /** Set by a drag, so that its end is not a click too. */
  const moved = useRef(false);

  const start = (event: ReactPointerEvent<HTMLElement>, id: string): void => {
    moved.current = false;
    if (event.button !== 0 || (event.target as Element).closest('button,input')) return;
    const card = event.currentTarget;
    const page = card.ownerDocument;
    const box = card.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY };
    let ghost: HTMLElement | null = null;
    const move = (at: PointerEvent): void => {
      if (!ghost && Math.hypot(at.clientX - from.x, at.clientY - from.y) < STARTS_AT) return;
      ghost ??= ghostOf(card);
      moved.current = true;
      ghost.style.transform = `translate(${box.left + at.clientX - from.x}px, ${box.top + at.clientY - from.y}px)`;
      setDragging({ id, over: dropAt(page, at.clientX, at.clientY) });
    };
    const end = (at: PointerEvent): void => {
      page.removeEventListener('pointermove', move);
      page.removeEventListener('pointerup', end);
      page.removeEventListener('pointercancel', end);
      if (!ghost) return;
      ghost.remove();
      setDragging(null);
      const drop = at.type === 'pointerup' ? dropAt(page, at.clientX, at.clientY) : null;
      if (drop) onDrop(id, drop);
    };
    page.addEventListener('pointermove', move);
    page.addEventListener('pointerup', end);
    page.addEventListener('pointercancel', end);
  };

  return { dragging, start, moved };
}
