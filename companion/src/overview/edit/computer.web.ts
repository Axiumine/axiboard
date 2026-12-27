// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useLayoutEffect, useRef } from 'react';

import { besides, type Direction, type Items } from '@axiboard/shared/overview/edit';
import type { EditKeys } from './computer';

// The keys of an Overview that is composed, as on the desktop: on a widget the arrows move it, with Shift they resize it, and
// Delete removes it; anywhere in the editor Cmd or Ctrl+Z undoes, and with Shift it does again. Escape is Android's back
// button (shell/shims/back-handler.ts).

export const EDITOR = 'overview-editor';
const NODE = 'overview-widget-';
export const widgetNode = (id: string): string => `${NODE}${id}`;

export const INERT: object = { inert: true };

// The card of a widget has buttons of its own, and a button cannot be in another.
const ROLE = 'group';
export const WIDGET_ROLE: object = { role: ROLE };

export const isUnderDialog = (): boolean => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

const ARROWS = new Map<string, Direction>([
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
]);

const isField = (target: Element): boolean => target.matches('input, textarea, select, [contenteditable]');

/** The widget an element is in. */
const widgetOf = (target: Element): string | null => target.closest(`[id^="${NODE}"]`)?.id.slice(NODE.length) ?? null;

/** Undo and redo, as the system writes them. */
function onHistory({ key, shiftKey, ctrlKey }: KeyboardEvent, { onUndo, onRedo }: EditKeys): boolean {
  const letter = key.toLowerCase();
  if (letter === 'z') {
    if (shiftKey) onRedo();
    else onUndo();
    return true;
  }
  if (letter !== 'y' || !ctrlKey) return false;
  onRedo();
  return true;
}

function onWidget({ key, shiftKey }: KeyboardEvent, target: Element, { onArrow, onRemove, onPick }: EditKeys): boolean {
  const id = widgetOf(target);
  if (id === null) return false;
  const to = ARROWS.get(key);
  if (to) onArrow(id, to, shiftKey);
  else if (key === 'Delete' || key === 'Backspace') onRemove(id);
  else if (key === 'Enter' && target.matches(`[role="${ROLE}"]`)) onPick(id);
  else return false;
  return true;
}

/** While a widget is held only Escape does something, and it puts it back. */
let isPageHeld = false;

function onKey(event: KeyboardEvent, keys: EditKeys): boolean {
  const { target } = event;
  if (isPageHeld || event.defaultPrevented || event.altKey || !(target instanceof Element) || isField(target) || isUnderDialog()) return false;
  if (target !== document.body && !target.closest(`#${EDITOR}`)) return false;
  return event.metaKey || event.ctrlKey ? onHistory(event, keys) : onWidget(event, target, keys);
}

const STOP = '[tabindex="0"], button';

/** Puts the focus on a widget: on itself, or on the first thing in it that takes it. */
function focusOn(id: string | null): void {
  const node = id === null ? null : document.getElementById(widgetNode(id));
  const stop = node?.matches(STOP) ? node : node?.querySelector<HTMLElement>(STOP);
  stop?.focus({ preventScroll: true });
}

/** The focus stays on the widget it was on when that one goes elsewhere in the page, and goes to the one beside it when it is gone. */
function useKeptFocus(isOn: boolean, items: Items): void {
  const focused = useRef<string | null>(null);
  const before = useRef(items);
  useEffect(() => {
    if (!isOn) return undefined;
    const onFocus = ({ target }: FocusEvent) => {
      focused.current = target instanceof Element ? widgetOf(target) : null;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [isOn]);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = items;
    const id = focused.current;
    if (id === null || last === items || (document.activeElement && document.activeElement !== document.body)) return;
    focusOn(items.some((item) => item.id === id) ? id : besides(last, id));
  }, [items]);
}

export function useEditKeys(isOn: boolean, keys: EditKeys): void {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });
  useKeptFocus(isOn, keys.items);
  useEffect(() => {
    if (!isOn) return undefined;
    const listen = (event: KeyboardEvent) => {
      if (onKey(event, latest.current)) event.preventDefault();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [isOn]);
}

export function useStillPage(isHeld: boolean): void {
  useEffect(() => {
    isPageHeld = isHeld;
    return () => {
      isPageHeld = false;
    };
  }, [isHeld]);
  // There from the start: a browser asks a listener that came after the finger did for nothing.
  useEffect(() => {
    const onMove = (event: TouchEvent) => {
      if (isPageHeld && event.cancelable) event.preventDefault();
    };
    window.addEventListener('touchmove', onMove, { passive: false });
    return () => window.removeEventListener('touchmove', onMove);
  }, []);
}
