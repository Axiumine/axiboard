// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Animated } from 'react-native';
import { Gesture, PointerType, type LegacyComposedGesture, type LegacyPanGesture } from 'react-native-gesture-handler';

import { ON_COMPUTER } from '@/shell/words';
import type { Drop, Items } from '@axiboard/shared/overview/edit';
import { movedBy, sizedBy, type GridPitch } from '@axiboard/shared/overview/edit-drag';
import type { Placed } from '@axiboard/shared/overview/types';
import { GAP } from '../fit';
import type { Viewport } from './sight';

// A widget dragged in the grid, by itself or by its corner: pressed and held with a finger, so that the page still scrolls, or
// at once with a mouse. The grid is drawn again only when the widget would land elsewhere: following the finger is `shift`.

type How = 'move' | 'size';

/** The widget that is held, and what letting it go now does. */
export type Held = { id: string; how: How; to: Drop };

/** The finger, as a gesture tells it: inside the widget, in the window, and how far it went. */
type Finger = { x: number; y: number; absoluteY: number; translationX: number; translationY: number };

export type DragPort = {
  /** The grid now; null while nothing can be moved in it. */
  grid: () => { items: Items; pitch: GridPitch; view: Viewport } | null;
  /** Where the part in sight starts in the window. */
  measureTop: (done: (top: number) => void) => void;
  scrollTo: (offset: number) => void;
  onHeld: (held: Held | null) => void;
  onDrop: (id: string, to: Drop) => void;
};

type Pressed = {
  item: Placed;
  how: How;
  pitch: GridPitch;
  view: Viewport;
  /** Where the part in sight started, how far it was scrolled since, and where it is in the window once it is known. */
  from: number;
  scrolled: number;
  top: number | null;
  finger: Finger;
  to: Drop;
};

/** The corner that resizes is as big as a finger. */
export const CORNER = 44;

function isOnCorner({ w, h }: Placed, { x, y, translationX, translationY }: Finger, { column, row }: GridPitch): boolean {
  return x - translationX > w * column - GAP - CORNER && y - translationY > h * row - GAP - CORNER;
}

/** Near the top or the bottom of what is in sight the page scrolls by itself, faster the nearer: by so much at each frame. */
const EDGE = 72;
const FASTEST = 14;

function scrollAt({ finger: { absoluteY }, top, view }: Pressed): number {
  if (top === null) return 0;
  const over = top + EDGE - absoluteY;
  const under = absoluteY - (top + view.height - EDGE);
  const near = Math.max(over, under);
  if (near <= 0) return 0;
  const by = (Math.min(near, EDGE) / EDGE) * FASTEST;
  return over > under ? -by : by;
}

const isSameDrop = (a: Drop, b: Drop): boolean => ('w' in a ? 'w' in b && a.w === b.w && a.h === b.h : 'x' in b && a.x === b.x && a.y === b.y);

export class GridDrag {
  /** How far what is held is from its place. */
  readonly shift = new Animated.ValueXY();
  /** The swipe between the tabs, if there is one. */
  readonly swipe: LegacyPanGesture | null;
  #port: DragPort | null = null;
  #pressed: Pressed | null = null;
  #frame = 0;

  constructor(swipe: LegacyPanGesture | null = null) {
    this.swipe = swipe;
  }

  /** The grid it drags in, as it is from now on. */
  connect(port: DragPort): void {
    this.#port = port;
  }

  start(id: string, finger: Finger): void {
    const port = this.#port;
    const grid = port?.grid();
    const item = grid?.items.find((one) => one.id === id);
    if (!port || !grid || !item || this.#pressed) return;
    const { pitch, view } = grid;
    const how = isOnCorner(item, finger, pitch) ? 'size' : 'move';
    const to = how === 'size' ? { w: item.w, h: item.h } : { x: item.x, y: item.y };
    const pressed: Pressed = { item, how, pitch, view, from: view.offset, scrolled: 0, top: null, finger, to };
    this.#pressed = pressed;
    this.shift.setValue({ x: 0, y: 0 });
    port.measureTop((top) => {
      pressed.top = top;
    });
    port.onHeld({ id, how, to });
    this.#frame = requestAnimationFrame(this.#scroll);
  }

  move(finger: Finger): void {
    if (!this.#pressed) return;
    this.#pressed.finger = finger;
    this.#follow(this.#pressed);
  }

  /** It is let go: where it is, or back in its place. False when nothing was held. */
  end(isDropped: boolean): boolean {
    const pressed = this.#pressed;
    if (!pressed) return false;
    this.#pressed = null;
    cancelAnimationFrame(this.#frame);
    this.#port?.onHeld(null);
    if (isDropped) this.#port?.onDrop(pressed.item.id, pressed.to);
    return true;
  }

  #follow(pressed: Pressed): void {
    const {
      item,
      how,
      pitch,
      scrolled,
      finger: { translationX: left, translationY },
    } = pressed;
    const offset = { left, top: translationY + scrolled };
    this.shift.setValue({ x: offset.left, y: offset.top });
    const to = how === 'size' ? sizedBy(item, offset, pitch) : movedBy(item, offset, pitch);
    if (isSameDrop(to, pressed.to)) return;
    pressed.to = to;
    this.#port?.onHeld({ id: item.id, how, to });
  }

  readonly #scroll = (): void => {
    const pressed = this.#pressed;
    if (!pressed) return;
    const { view, from, scrolled } = pressed;
    const at = from + scrolled;
    const to = Math.max(0, Math.min(Math.max(at, view.content - view.height), at + scrollAt(pressed)));
    if (to !== at) {
      pressed.scrolled = to - from;
      this.#port?.scrollTo(to);
      this.#follow(pressed);
    }
    this.#frame = requestAnimationFrame(this.#scroll);
  };
}

/** How long a finger stays still on a widget to take it. */
const HOLD_MS = 250;
/** How far a mouse goes to drag it. */
const MOUSE_DISTANCE = 5;

/** What a finger or a mouse does on a widget: drags it, or with a tap opens its size. */
export function widgetGesture(id: string, drag: GridDrag, onPick: (id: string) => void): LegacyComposedGesture {
  const follow = (pan: LegacyPanGesture) =>
    pan
      .runOnJS(true)
      .onStart((event) => drag.start(id, event))
      .onUpdate((event) => drag.move(event))
      .onEnd((_event, isDone) => {
        drag.end(isDone);
      });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((_event, isDone) => {
      if (isDone) onPick(id);
    });
  const hold = follow(Gesture.Pan().activateAfterLongPress(HOLD_MS));
  // On a phone a mouse presses and holds as a finger does: there a gesture cannot be stopped from here.
  if (!ON_COMPUTER) return Gesture.Race(hold, tap);
  const mouse = follow(Gesture.Pan().minDistance(MOUSE_DISTANCE)).onTouchesDown((event, manager) => {
    if (event.pointerType !== PointerType.MOUSE) manager.fail();
  });
  // The swipe waits for the mouse: dragged sideways, a corner is behind it at once, and the swipe would take it first.
  return Gesture.Race(drag.swipe ? mouse.blocksExternalGesture(drag.swipe) : mouse, hold, tap);
}
