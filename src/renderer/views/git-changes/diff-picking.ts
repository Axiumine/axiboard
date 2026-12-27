// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Picking the lines of a diff to stage: a click or a drag over the gutter,
// Shift+click for a range, and the lines a text selection touches.
import type * as React from 'react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import type { GitTabState } from './changes-model';
import type { GitTabStore } from './changes-store';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { elementOf } from '../../ui/event-target';

/** A document of the tests' fake DOM may have no getSelection. */
function selectionOf(doc: { getSelection?: () => Selection | null }): Selection | null | undefined {
  return doc.getSelection?.();
}

/** The changed lines of the diff that the text selected with the mouse touches, in `pane`. */
export function linesInTextSelection(pane: HTMLElement): number[] {
  const selection = selectionOf(pane.ownerDocument);
  if (!selection || selection.isCollapsed || !selection.rangeCount) return [];
  const range = selection.getRangeAt(0);
  const lines: number[] = [];
  for (const line of pane.querySelectorAll<HTMLElement>('.git-dl[data-index]')) {
    if (range.intersectsNode(line)) lines.push(Number(line.dataset.index));
  }
  return lines;
}

/** The diff whose lines are picked. */
export interface Picking {
  readonly store: Pick<GitTabStore, 'drag' | 'emit'>;
  readonly state: GitTabState;
  readonly key: string;
  readonly picked: Set<number>;
  readonly parsed: ParsedDiff;
}

function between({ parsed }: Picking, a: number, b: number): number[] {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return DiffModel.changedLineIndices(parsed).filter((i) => i >= lo && i <= hi);
}

/** Pick or drop the line pressed on, and go on doing that to the lines dragged over. */
function startDrag({ store, state, key, picked }: Picking, index: number): void {
  const on = !picked.has(index);
  store.drag = { anchor: index, on, base: new Set(picked) };
  state.pickAnchor = { key, index };
  if (on) picked.add(index);
  else picked.delete(index);
  store.emit();
  const stop = (): void => {
    store.drag = null;
    stopListening();
  };
  const stopListening = listenOnBothWindows('document', 'mouseup', stop);
}

function pressLine(picking: Picking, event: React.MouseEvent): void {
  const { store, state, key, picked } = picking;
  const gutter = elementOf(event.target)?.closest('.git-dl-gutter');
  const line = gutter?.closest<HTMLElement>('.git-dl[data-index]');
  if (!line || event.button !== 0) return;
  event.preventDefault();
  const index = Number(line.dataset.index);
  if (event.shiftKey && state.pickAnchor?.key === key) {
    for (const i of between(picking, state.pickAnchor.index, index)) picked.add(i);
    store.emit();
    return;
  }
  startDrag(picking, index);
}

function dragOver(picking: Picking, event: React.MouseEvent): void {
  const { store, picked } = picking;
  const drag = store.drag;
  if (!drag) return;
  const line = elementOf(event.target)?.closest<HTMLElement>('.git-dl[data-index]');
  if (!line) return;
  const range = new Set(between(picking, drag.anchor, Number(line.dataset.index)));
  picked.clear();
  for (const i of drag.base) picked.add(i);
  for (const i of range) {
    if (drag.on) picked.add(i);
    else picked.delete(i);
  }
  store.emit();
}

/** The mouse handlers of a diff pane whose lines can be picked. */
export function pickingHandlers(picking: Picking): Pick<React.HTMLAttributes<HTMLDivElement>, 'onMouseDown' | 'onMouseOver'> {
  return {
    onMouseDown: (event) => {
      pressLine(picking, event);
    },
    onMouseOver: (event) => {
      dragOver(picking, event);
    },
  };
}
