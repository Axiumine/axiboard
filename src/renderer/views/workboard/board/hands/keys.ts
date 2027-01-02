// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// keys.ts — the keys of the board, heard only with the focus in it and never while writing. A press that is a shortcut of the
// app is left to it, and one the board does not use goes on.
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Kit } from '../kit';
import { commandKey } from './keys-command';
import { plainKey } from './keys-plain';

const FIELDS = 'input, textarea, select, [contenteditable="true"]';
/** Keys that press a button or a row of a list in focus. */
const PRESSES = new Set(['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function isElsewhere(kit: Kit, event: ReactKeyboardEvent): boolean {
  if (event.defaultPrevented || event.nativeEvent.isComposing || kit.host.isAppShortcut(event.nativeEvent)) return true;
  const target = event.target as Element;
  if (target.closest(FIELDS) || kit.ui.getState().popup) return true;
  return PRESSES.has(event.key) && target.closest('button, [role="menu"], [role="tree"]') !== null;
}

export function keyDown(kit: Kit, event: ReactKeyboardEvent): void {
  if (isElsewhere(kit, event)) return;
  const press = event.nativeEvent;
  const isUsed = press.metaKey || press.ctrlKey ? commandKey(kit, press) : plainKey(kit, press);
  if (!isUsed) return;
  event.preventDefault();
  event.stopPropagation();
}

export function keyUp(kit: Kit, event: ReactKeyboardEvent): void {
  if (event.code === 'Space') kit.ui.setState({ isSpaceDown: false });
}
