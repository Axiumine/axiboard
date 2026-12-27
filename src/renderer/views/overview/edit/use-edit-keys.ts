// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Overview while it is composed (the KeymapService's binding `overview-edit`): on a widget the arrows move it,
// Shift and an arrow resize it, Delete takes it away; anywhere in the editor Cmd or Ctrl+Z undoes, with Shift it does again,
// and Escape is Cancel, or puts back what is being dragged.
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { Direction } from '../../../../../shared/src/overview/edit';
import { registerKeys } from '../../../app/keymap/keymap';
import { DIALOGS } from '../../../app/shortcuts/bindings';
import type { DragHandle } from './use-drag';
import type { EditNow } from './use-edit';

interface KeysOf {
  editor: RefObject<HTMLElement | null>;
  edit: EditNow;
  drag: DragHandle;
  /** Escape, with nothing held. */
  onEscape: () => void;
}

const ARROWS = new Map<string, Direction>([
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
]);

const WIDER: Readonly<Record<Direction, { w: number; h: number }>> = { left: { w: -1, h: 0 }, right: { w: 1, h: 0 }, up: { w: 0, h: -1 }, down: { w: 0, h: 1 } };

/** Where the keys write, or choose. */
const isField = (target: Element): boolean => target.matches('input, textarea, select, [contenteditable]');

/** The keys on a widget, or on one of its buttons. */
function onWidget(event: KeyboardEvent, target: Element, edit: EditNow): boolean {
  const id = target.closest<HTMLElement>('[data-slot]')?.dataset['slot'];
  const item = edit.items.find((one) => one.id === id);
  if (!item) return false;
  if (event.key === 'Delete' || event.key === 'Backspace') {
    edit.remove(item.id);
    return true;
  }
  const to = ARROWS.get(event.key);
  if (!to) return false;
  if (event.shiftKey) edit.resize(item.id, item.w + WIDER[to].w, item.h + WIDER[to].h);
  else edit.nudge(item.id, to);
  return true;
}

/** Undo and redo, as the system writes them; a text field has its own. */
function onHistory({ key, shiftKey, ctrlKey }: KeyboardEvent, edit: EditNow): boolean {
  const letter = key.toLowerCase();
  if (letter === 'z') {
    if (shiftKey) edit.redo();
    else edit.undo();
    return true;
  }
  if (letter !== 'y' || !ctrlKey) return false;
  edit.redo();
  return true;
}

function onKey(event: KeyboardEvent, target: Element, { edit, drag, onEscape }: KeysOf): boolean {
  // While something is held only Escape does something, and it puts it back.
  if (drag.isHeld()) {
    if (event.key === 'Escape') drag.putBack();
    return event.key === 'Escape';
  }
  if (event.altKey) return false;
  if (event.metaKey || event.ctrlKey) return !isField(target) && onHistory(event, edit);
  if (event.key === 'Escape') {
    onEscape();
    return true;
  }
  return !isField(target) && onWidget(event, target, edit);
}

/** The editor is in sight and the key is for it: not for a dialog over it, nor for another part of the page. */
function isForEditor(target: EventTarget | null, editor: HTMLElement | null): target is Element {
  if (!editor || editor.getClientRects().length === 0 || document.querySelector(DIALOGS)) return false;
  return target instanceof Element && (target === document.body || editor.contains(target));
}

export function useEditKeys(keys: KeysOf): void {
  const latest = useRef(keys);
  useLayoutEffect(() => {
    latest.current = keys;
  });
  useEffect(
    () =>
      registerKeys({
        id: 'overview-edit',
        target: 'document',
        phase: 'bubble',
        windows: 'this',
        handler: (event) => {
          const { target } = event;
          if (event.defaultPrevented || event.isComposing || !isForEditor(target, latest.current.editor.current)) return false;
          if (!onKey(event, target, latest.current)) return false;
          event.preventDefault();
          event.stopPropagation();
          return true;
        },
      }),
    [],
  );
}
