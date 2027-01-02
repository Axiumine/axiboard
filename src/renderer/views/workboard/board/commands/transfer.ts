// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// transfer.ts — the clipboard and drop events of the board, kept off what is typed in a field.
import type { ClipboardEvent, DragEvent } from 'react';
import type { Point } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { copy, cut, paste, pasteText } from './clipboard';
import { addPictures } from './images';

const isField = (target: EventTarget): boolean => target instanceof Element && target.closest('input, textarea, [contenteditable="true"]') !== null;

export function clipboardData(kit: Kit, event: ClipboardEvent, what: 'copy' | 'cut' | 'paste', at?: Point): void {
  if (isField(event.target)) return;
  const act = { copy, cut, paste: (board: Kit, data: DataTransfer) => paste(board, data, at) }[what];
  if (act(kit, event.clipboardData)) event.preventDefault();
}

export function takeDrop(kit: Kit, event: DragEvent): void {
  event.preventDefault();
  const at = kit.engine.pointAt(event.clientX, event.clientY);
  const files = [...event.dataTransfer.files];
  const text = event.dataTransfer.getData('text/plain');
  if (files.length > 0) void addPictures(kit, files, at);
  else if (text.trim()) pasteText(kit, text, at);
}
