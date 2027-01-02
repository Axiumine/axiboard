// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pointer does on a page, by the tool held: selecting text, drawing, placing a text or a comment.
import type { PageLayout, PdfTextSegment } from '@embedpdf/engine';
import { highlight, ink, note } from './edits';
import type { Point } from './geometry';
import type { Selection, Store } from './state';

/** A drag under way on a page. */
export interface Drag {
  move(point: Point): void;
  end(): void;
}

export interface Shown {
  stroke: (points: Point[]) => void;
  /** Where a new text is being typed. */
  typing: (at: Point) => void;
}

/** The text between two points of a page, as the engine lays it out. */
async function textSelector(store: Store, page: PageLayout, from: Point): Promise<Drag | null> {
  const { handle } = store.get();
  if (!handle) return null;
  const pageHandle = handle.page(page.ref);
  const layout = await pageHandle.text.layout();
  const start = layout.charAt(from);
  if (start === null) return null;
  let end = start;
  let range = { start, count: 0 };
  let segments: PdfTextSegment[] = [];
  return {
    move: (point) => {
      end = layout.charAt(point) ?? end;
      range = { start: Math.min(start, end), count: Math.abs(end - start) + 1 };
      segments = layout.segments(range);
      store.set({ selection: { page: page.ref, segments, text: '' } });
    },
    end: () => {
      if (!segments.length) return;
      void pageHandle.text.slice(range).then((text) => finishSelection(store, { page: page.ref, segments, text }));
    },
  };
}

/** With the highlighter held the selection is marked at once; else it stays, to be copied or marked. */
function finishSelection(store: Store, selection: Selection): void {
  if (store.get().tool !== 'highlight') store.set({ selection });
  else void highlight(store, selection).then(() => store.set({ selection: null }));
}

function pen(store: Store, page: PageLayout, from: Point, shown: Shown): Drag {
  const points = [from];
  return {
    move: (point) => {
      points.push(point);
      shown.stroke([...points]);
    },
    end: () => {
      if (points.length > 1) void ink(store, page.ref, points).then(() => shown.stroke([]));
    },
  };
}

/** What starts where the pointer went down; null when nothing follows it. */
export async function startDrag(store: Store, page: PageLayout, from: Point, shown: Shown): Promise<Drag | null> {
  const { tool, rights } = store.get();
  if (tool === 'draw') return pen(store, page, from, shown);
  if (tool === 'text') shown.typing(from);
  else if (tool === 'comment' && rights.annotate) {
    const made = await note(store, page.ref, from);
    store.set({ tool: 'select', comments: true, writing: made });
  } else {
    store.set({ selection: null });
    return textSelector(store, page, from);
  }
  return null;
}
