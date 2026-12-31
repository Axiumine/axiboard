// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu on a selected text of the Chat: Copy and Ask an agent.
import type { MouseEvent } from 'react';
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { canAsk } from './ask-dialog';
import { askMenuItem } from './ask-menu';

/** The text selected inside `panel`; '' for none, and for the selection of a field, whose own menu it keeps. */
function selectedIn(panel: Element, target: EventTarget | null): string {
  if (target instanceof Element && target.closest('textarea, input')) return '';
  const selection = panel.ownerDocument.getSelection();
  return selection && panel.contains(selection.anchorNode) ? selection.toString() : '';
}

export function showChatSelectionMenu(event: MouseEvent<HTMLElement>, sessionId: string): void {
  const text = selectedIn(event.currentTarget, event.target);
  if (!text.trim()) return;
  event.preventDefault();
  const copy = { label: 'Copy', icon: PICONS.file(13), onClick: () => void window.api.writeClipboard(text) };
  showContextMenu([copy, canAsk() && askMenuItem({ selection: text, fromSessionId: sessionId })], { x: event.clientX, y: event.clientY });
}
