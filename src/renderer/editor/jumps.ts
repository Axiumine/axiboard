// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Moving in a file by its parts: to the next or previous function or method,
// and to the first or last line on screen.
import { EditorView } from '@codemirror/view';
import { documentSymbols } from './symbols';

const METHOD_KINDS = new Set(['function', 'method']);

function moveTo(view: EditorView, pos: number, y: 'center' | 'nearest'): boolean {
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y }), userEvent: 'select' });
  return true;
}

/** The function or method that starts after the cursor's line (before it, with -1). */
function goToMethod(view: EditorView, direction: 1 | -1): boolean {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const starts = documentSymbols(state)
    .filter((s) => METHOD_KINDS.has(s.kind))
    .map((s) => s.from);
  const to = direction > 0 ? starts.find((from) => from > line.to) : starts.findLast((from) => from < line.from);
  return to === undefined ? false : moveTo(view, to, 'center');
}

const nextMethod = (view: EditorView): boolean => goToMethod(view, 1);
const previousMethod = (view: EditorView): boolean => goToMethod(view, -1);

/** The first line wholly on screen, and the last. */
function goToScreenTop(view: EditorView): boolean {
  const top = view.scrollDOM.scrollTop;
  const block = view.lineBlockAtHeight(top);
  const next = block.top < top && block.to < view.state.doc.length ? block.to + 1 : block.from;
  return moveTo(view, next, 'nearest');
}

function goToScreenBottom(view: EditorView): boolean {
  const bottom = view.scrollDOM.scrollTop + view.scrollDOM.clientHeight;
  const block = view.lineBlockAtHeight(bottom);
  return moveTo(view, block.bottom > bottom && block.from > 0 ? view.state.doc.lineAt(block.from - 1).from : block.from, 'nearest');
}

export { nextMethod, previousMethod, goToScreenTop, goToScreenBottom };
