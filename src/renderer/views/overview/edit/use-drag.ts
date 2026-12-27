// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dragging a widget of the grid by itself or by its corner, or one from the catalogue. While it is held the grid shows where
// it would land (Held.to, edit.ts's dropWidget); it is a step of the edit only when it is let go. What follows the pointer
// is moved here and not by React, so that a frame costs the move of one element.
import { createRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { Drop } from '../../../../../shared/src/overview/edit';
import { movedBy, pickedTo, sizedBy, type GridPitch, type Offset } from '../../../../../shared/src/overview/edit-drag';
import type { EditStore } from '../../../../../shared/src/overview/edit-store';
import { COLUMNS } from '../../../../../shared/src/overview/layout';
import type { Placed } from '../../../../../shared/src/overview/types';
import { present } from '../../../../common/present';
import { followPointer } from '../../../ui/follow-pointer';

/** The space between two widgets, and from one row to the next with it: overview.css and fit.ts have them too. */
export const GAP = 12;
export const ROW = 40;

/** How far the pointer goes before a press is a drag. */
const STARTS_AT = 5;
/** So near the edge of the grid's view it scrolls, by so much for each frame. */
const EDGE = 50;
const SCROLL = 10;

export type How = 'move' | 'size' | 'new';

/** What is held, and where it would go now; null for one of the catalogue that is not over the grid. */
export interface Held {
  id: string;
  how: How;
  to: Drop | null;
}

/** The elements a drag needs: the whole editor, the part of it that scrolls, the grid in that, and what follows the pointer from the catalogue. */
export interface Places {
  editor: RefObject<HTMLDivElement | null>;
  stage: RefObject<HTMLDivElement | null>;
  board: RefObject<HTMLDivElement | null>;
  ghost: RefObject<HTMLDivElement | null>;
}

export const usePlaces = (): Places => useState<Places>(() => ({ editor: createRef(), stage: createRef(), board: createRef(), ghost: createRef() }))[0];

interface DragOf {
  id: string;
  how: How;
  /** Where it was; null for one of the catalogue. */
  item: Placed | null;
  /** What is moved: the widget, or the ghost of one of the catalogue; null for a corner. */
  mover: HTMLElement | null;
}

interface DragEvents {
  onHold: (held: Held) => void;
  /** It is over; `to` is null when it goes back where it was. */
  onEnd: (id: string, to: Drop | null, wasHeld: boolean) => void;
}

const isSame = (a: Drop | null, b: Drop | null): boolean => JSON.stringify(a) === JSON.stringify(b);

const isIn = ({ left, right, top, bottom }: DOMRect, x: number, y: number): boolean => x >= left && x <= right && y >= top && y <= bottom;

class Drag {
  readonly #what: DragOf;
  readonly #press: { x: number; y: number };
  readonly #editor: HTMLElement;
  readonly #stage: HTMLElement;
  readonly #board: HTMLElement;
  readonly #events: DragEvents;
  readonly #pitch: GridPitch;
  /** Where the grid was at the press: it scrolls under the pointer. */
  readonly #boardTop: number;
  #moved: Offset = { left: 0, top: 0 };
  #to: Drop | null = null;
  #frame: number | null = null;

  constructor(what: DragOf, press: PointerEvent, places: Places, events: DragEvents) {
    this.#what = what;
    this.#press = { x: press.clientX, y: press.clientY };
    this.#editor = present(places.editor.current, 'editor');
    this.#stage = present(places.stage.current, 'stage');
    this.#board = present(places.board.current, 'board');
    this.#events = events;
    const { width, top } = this.#board.getBoundingClientRect();
    this.#pitch = { column: (width + GAP) / COLUMNS, row: ROW };
    this.#boardTop = top;
  }

  get isHeld(): boolean {
    return this.#frame !== null;
  }

  move(left: number, top: number): void {
    this.#moved = { left, top };
    if (this.isHeld) {
      this.#follow();
    } else if (Math.hypot(left, top) >= STARTS_AT) {
      this.#frame = requestAnimationFrame(this.#scroll);
      this.#to = this.#place();
      this.#hold();
    }
  }

  end(isReleased: boolean): void {
    const wasHeld = this.isHeld;
    if (this.#frame !== null) cancelAnimationFrame(this.#frame);
    this.#frame = null;
    if (this.#what.mover) this.#what.mover.style.translate = '';
    this.#events.onEnd(this.#what.id, wasHeld && isReleased ? this.#to : null, wasHeld);
  }

  #hold(): void {
    const { id, how } = this.#what;
    this.#events.onHold({ id, how, to: this.#to });
  }

  #follow(): void {
    const to = this.#place();
    if (isSame(to, this.#to)) return;
    this.#to = to;
    this.#hold();
  }

  /** Moves what follows the pointer, and says where it would go. */
  #place(): Drop | null {
    const { how, item } = this.#what;
    const board = this.#board.getBoundingClientRect();
    if (!item) return this.#placeNew(board);
    const moved = { left: this.#moved.left, top: this.#moved.top + this.#boardTop - board.top };
    this.#slide(moved);
    return how === 'size' ? sizedBy(item, moved, this.#pitch) : movedBy(item, moved, this.#pitch);
  }

  #placeNew(board: DOMRect): Drop | null {
    const { x, y } = this.#point();
    const editor = this.#editor.getBoundingClientRect();
    this.#slide({ left: x - editor.left, top: y - editor.top });
    return isIn(this.#stage.getBoundingClientRect(), x, y) ? pickedTo({ left: x - board.left, top: y - board.top }, this.#pitch) : null;
  }

  #slide({ left, top }: Offset): void {
    if (this.#what.mover) this.#what.mover.style.translate = `${left}px ${top}px`;
  }

  #point(): { x: number; y: number } {
    return { x: this.#press.x + this.#moved.left, y: this.#press.y + this.#moved.top };
  }

  /** At each frame: near the top or the bottom the grid scrolls, and what is held goes along with it. */
  readonly #scroll = (): void => {
    this.#frame = requestAnimationFrame(this.#scroll);
    const { x, y } = this.#point();
    const view = this.#stage.getBoundingClientRect();
    if (x < view.left || x > view.right) return;
    const before = this.#stage.scrollTop;
    if (y < view.top + EDGE) this.#stage.scrollTop -= SCROLL;
    else if (y > view.bottom - EDGE) this.#stage.scrollTop += SCROLL;
    if (this.#stage.scrollTop !== before) this.#follow();
  };
}

export interface DragHandle {
  held: Held | null;
  /** On the pointer down of what can be dragged. */
  press: (event: ReactPointerEvent<HTMLElement>, id: string, how: How) => void;
  isHeld: () => boolean;
  /** Puts back what is held. */
  putBack: () => void;
  /** The click that comes with letting go of what was dragged is not a press of it. */
  isDragClick: () => boolean;
}

/** What a press on `handle` holds; null when that widget is not in the grid any more. */
function dragOf(id: string, how: How, handle: HTMLElement, { places, store }: { places: Places; store: EditStore }): DragOf | null {
  if (how === 'new') return { id, how, item: null, mover: places.ghost.current };
  const item = store.state().edit.items.find((one) => one.id === id);
  return item ? { id, how, item, mover: how === 'move' ? handle.closest<HTMLElement>('[data-slot]') : null } : null;
}

export function useDrag(places: Places, store: EditStore): DragHandle {
  const [held, setHeld] = useState<Held | null>(null);
  const now = useRef<{ drag: Drag; stop: () => void } | null>(null);
  const isJustOver = useRef(false);

  const press = useCallback(
    (event: ReactPointerEvent<HTMLElement>, id: string, how: How) => {
      if (now.current || event.button !== 0 || !event.isPrimary || store.state().isSaving) return;
      const handle = event.currentTarget;
      const what = dragOf(id, how, handle, { places, store });
      if (!what) return;
      const drag = new Drag(what, event.nativeEvent, places, {
        onHold: setHeld,
        onEnd: (ended, to, wasHeld) => {
          now.current = null;
          setHeld(null);
          if (to) store.drop(ended, to);
          // The click comes before any timer.
          isJustOver.current = wasHeld;
          setTimeout(() => {
            isJustOver.current = false;
          });
        },
      });
      const stop = followPointer(handle, event.nativeEvent, {
        onMove: (dx, dy) => {
          drag.move(dx, dy);
        },
        onEnd: (isReleased) => {
          drag.end(isReleased);
        },
      });
      now.current = { drag, stop };
    },
    [places, store],
  );

  const putBack = useCallback(() => {
    now.current?.stop();
  }, []);
  useEffect(() => putBack, [putBack]);
  const isHeld = useCallback(() => now.current?.drag.isHeld === true, []);
  const isDragClick = useCallback(() => isJustOver.current, []);
  return useMemo(() => ({ held, press, isHeld, putBack, isDragClick }), [held, press, isHeld, putBack, isDragClick]);
}
