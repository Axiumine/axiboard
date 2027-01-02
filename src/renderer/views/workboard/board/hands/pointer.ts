// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pointer.ts — what a press on the board starts, by the tool, the button and what is under it; and following it to the end.
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Kit } from '../kit';
import { select, toggle } from '../session/select';
import { endWriting } from '../session/writing';
import { create } from './create';
import type { Gesture } from './gesture';
import { hitTest, type Hit } from './hit';
import { marquee } from './marquee';
import { move } from './move';
import { pan } from './pan';
import { resize, type Handle } from './resize';
import { tick } from './tick';
import { pinch, type Finger } from './touch';
import { connect, endAt, moveEnd } from './wire';

/** What takes its own presses: fields, buttons, the editor, and the parts of a widget that say so. */
const OWN = 'input, textarea, select, button, a, [contenteditable="true"], [data-own-pointer]';
const SLOP = 3;

interface Press {
  gesture: Gesture | null;
  from: PointerEvent;
  isMoved: boolean;
  /** Where the pointers that are down are, for the pinch of two fingers. */
  fingers: Map<number, Finger>;
}

const presses = new WeakMap<Kit, Press>();

function pressOf(kit: Kit, from: PointerEvent): Press {
  let press = presses.get(kit);
  if (!press) {
    press = { gesture: null, from, isMoved: false, fingers: new Map() };
    presses.set(kit, press);
  }
  return press;
}

function onHandle(kit: Kit, from: PointerEvent, target: Element): Gesture | null | undefined {
  const handle = target.closest('[data-handle]')?.getAttribute('data-handle');
  if (handle) return resize(kit, from, handle as Handle);
  const [chosen] = kit.ui.getState().selection;
  const side = target.closest('[data-anchor]')?.getAttribute('data-anchor');
  if (side && chosen) return connect(kit, { el: chosen, anchor: side as 'n' | 'e' | 's' | 'w' });
  const end = target.closest('[data-end]')?.getAttribute('data-end');
  if (end && chosen) return moveEnd(kit, chosen, end === 'from' ? 'from' : 'to');
  return undefined;
}

/** A press with Select: on an element it drags it, on nothing it draws a marquee. */
function choose(kit: Kit, from: PointerEvent, hit: Hit | null): Gesture | null {
  if (!hit || hit.isGround) return marquee(kit, from, hit?.element.id ?? null);
  const { id } = hit.element;
  if (from.shiftKey && kit.ui.getState().selection.has(id)) {
    toggle(kit, id);
    return null;
  }
  return take(kit, from, hit.element);
}

/** Chooses what was pressed and drags it; what is locked is only chosen. */
function take(kit: Kit, from: PointerEvent, { id, lock }: Hit['element']): Gesture | null {
  const { selection } = kit.ui.getState();
  const isChosen = selection.has(id);
  if (!isChosen) select(kit, [id], { add: from.shiftKey });
  if (lock) return null;
  return move(kit, from, isChosen && selection.size > 1 ? id : null);
}

/** A finger moves the board, unless it is on what is chosen. */
function touched(kit: Kit, from: PointerEvent, hit: Hit | null): Gesture {
  if (hit && !hit.isGround && kit.ui.getState().selection.has(hit.element.id)) return move(kit, from, null);
  const dragged = pan(kit, from);
  return {
    ...dragged,
    end: (_event, isMoved) => {
      if (!isMoved) select(kit, hit ? [hit.element.id] : []);
    },
  };
}

function withTool(kit: Kit, from: PointerEvent): Gesture | null {
  const { tool } = kit.ui.getState();
  const at = kit.engine.pointAt(from.clientX, from.clientY);
  if (tool === 'connector') return connect(kit, endAt(kit, at));
  if (tool !== 'select' && tool !== 'hand') return create(kit, from, tool);
  const hit = hitTest(kit, at);
  return from.pointerType === 'touch' ? touched(kit, from, hit) : choose(kit, from, hit);
}

function started(kit: Kit, from: PointerEvent, target: Element): Gesture | null {
  const { tool, isSpaceDown } = kit.ui.getState();
  if (from.button === 1 || isSpaceDown || tool === 'hand') return pan(kit, from);
  const handled = onHandle(kit, from, target);
  return handled === undefined ? withTool(kit, from) : handled;
}

export function pointerDown(kit: Kit, event: ReactPointerEvent): void {
  const target = event.target as Element;
  if (event.button === 2 || target.closest(OWN)) return;
  event.preventDefault();
  endWriting(kit);
  kit.focus();
  kit.ui.setState({ popup: null });
  // A press on the board ends the writing in a widget, which saves.
  if (kit.ui.getState().editor?.where === 'here') kit.ui.setState({ editor: null });
  if (kit.ui.getState().tool === 'select' && tick(kit, event.nativeEvent, target)) return;
  const from = event.nativeEvent;
  event.currentTarget.setPointerCapture(event.pointerId);
  const press = pressOf(kit, from);
  press.fingers.set(event.pointerId, [event.clientX, event.clientY]);
  if (press.fingers.size === 2) {
    press.gesture?.cancel();
    press.gesture = pinch(kit, press.fingers);
    return;
  }
  press.from = from;
  press.isMoved = false;
  press.gesture = started(kit, from, target);
}

export function pointerMove(kit: Kit, event: PointerEvent): void {
  const press = presses.get(kit);
  if (!press?.fingers.has(event.pointerId)) return;
  press.fingers.set(event.pointerId, [event.clientX, event.clientY]);
  press.isMoved ||= press.fingers.size > 1 || Math.hypot(event.clientX - press.from.clientX, event.clientY - press.from.clientY) >= SLOP;
  if (press.isMoved) press.gesture?.move(event);
}

export function pointerUp(kit: Kit, event: PointerEvent): void {
  const press = presses.get(kit);
  if (!press?.fingers.delete(event.pointerId)) return;
  const { gesture, isMoved } = press;
  press.gesture = null;
  if (event.type === 'pointercancel') gesture?.cancel();
  else gesture?.end(event, isMoved);
}

/** Gives up the drag there is; false when there is none. */
export function cancelGesture(kit: Kit): boolean {
  const press = presses.get(kit);
  if (!press?.gesture) return false;
  press.gesture.cancel();
  press.gesture = null;
  return true;
}
