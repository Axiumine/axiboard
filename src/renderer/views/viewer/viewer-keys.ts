// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of a viewer: which of the editor's find keys an event is, and whether a field has it.
import { fieldsIn } from '../../../common/unknown-values';

export const IS_MAC_VIEWER = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

function isReplaceKey(e: KeyboardEvent, key: string): boolean {
  return IS_MAC_VIEWER
    ? e.metaKey && e.altKey && !e.ctrlKey && e.code === 'KeyF'
    : e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && key === 'h';
}

/** F3, or Cmd+G on a Mac: the next or previous match. */
function isStepKey(e: KeyboardEvent, key: string): boolean {
  return key === 'f3' || (IS_MAC_VIEWER && e.metaKey && !e.altKey && !e.ctrlKey && e.code === 'KeyG');
}

const isGotoLineKey = (e: KeyboardEvent, key: string): boolean => e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === 'g';

/** Cmd/Ctrl+F (find) and Cmd/Ctrl+Shift+O (symbol). */
function commandKey(e: KeyboardEvent, key: string): 'find' | 'symbol' | null {
  const mod = IS_MAC_VIEWER ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return null;
  if (!e.shiftKey && key === 'f') return 'find';
  return e.shiftKey && key === 'o' ? 'symbol' : null;
}

/**
 * Which of the editor's keys `e` is, as its find bar takes them
 * (codemirror-bundle.js, editor/find.mjs): find, replace, next, previous,
 * gotoLine, symbol; null for any other key.
 */
export function viewerFindKey(e: KeyboardEvent): string | null {
  const key = (e.key || '').toLowerCase();
  if (isReplaceKey(e, key)) return 'replace';
  if (isStepKey(e, key)) return e.shiftKey ? 'previous' : 'next';
  if (isGotoLineKey(e, key)) return 'gotoLine';
  return commandKey(e, key);
}

export function isTypingTarget(target: unknown): boolean {
  const { isContentEditable, tagName } = fieldsIn(target);
  return !!isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(String(tagName));
}
