// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// card.ts — what a widget's card shows of its view, whatever draws it: the content there is, what stands under it and in
// its head, and how high it is.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CardFit } from './fit';
import type { Action, CatalogEntry, ReadyView, RowButton, Trouble, WidgetView } from './types';
import { clockText } from './when';
import type { WidgetDef } from './widget';

/** What a card knows of its widget: what the catalogue says of it, and its definition when there is one. */
type CardDef = CatalogEntry & Partial<Pick<WidgetDef, 'shape' | 'opens'>>;

/** What there is to draw, and what could not be read of it: a view that failed still has the last one that did not. */
function readOf(view: WidgetView): { ready: ReadyView | null; trouble: Trouble | undefined; saysWhy: boolean } {
  if (view.state === 'ready') return { ready: view, trouble: view.trouble, saysWhy: false };
  if (view.state === 'error' && view.last) return { ready: view.last, trouble: view, saysWhy: !!view.why };
  return { ready: null, trouble: undefined, saysWhy: false };
}

/** What “Open” does. A widget of the Overview itself has no tab to open. */
const opensOf = ({ opens, tab }: CardDef, view: WidgetView): Action | null =>
  readOf(view).ready?.opens ?? opens ?? (tab === 'overview' ? null : { op: 'open-tab', tab });

/** What can be done where there is no content. */
const actOf = (view: WidgetView): RowButton | undefined => (view.state === 'loading' || view.state === 'ready' || readOf(view).ready ? undefined : view.act);

/** “as of 14:05”, when that is not now: with a part that failed, only some of what is shown is of that time. */
function timeText(view: WidgetView, now: number): string {
  const asOf = view.state === 'empty' ? view.asOf : readOf(view).ready?.asOf;
  if (asOf === undefined) return '';
  return `${view.state === 'ready' && view.trouble ? 'some ' : ''}as of ${clockText(asOf, now)}`;
}

/** The least its content is left: a row and the line that counts the others, or all of it when that is less. */
function leastOf(fit: CardFit, ready: ReadyView | null): number {
  const body = ready?.body;
  return body?.kind === 'bars' && body.as === 'list' ? Math.min(fit.least, body.bars.length * fit.heights.bar) : fit.least;
}

interface Under { height: number; note: string | undefined; trouble: Trouble | undefined; saysWhy: boolean }

/** What there is room for under the content, which comes first: a low card has what could not be read in its head. */
function underOf(fit: CardFit, view: WidgetView, room: number): Under {
  const { ready, trouble, saysWhy } = readOf(view);
  const least = leastOf(fit, ready);
  let height = 0;
  const take = (line: number): boolean => {
    if (room - height - line < least) return false;
    height += line;
    return true;
  };
  const hasTrouble = !!trouble && take(fit.heights.trouble);
  const hasWhy = hasTrouble && saysWhy && take(fit.heights.why);
  const note = ready?.note;
  const hasNote = !!note && take(fit.heights.line);
  return { height, note: hasNote ? note : undefined, trouble: hasTrouble ? trouble : undefined, saysWhy: hasWhy };
}

interface Space {
  /** For its content; Infinity where it takes all it needs. */
  room: number;
  /** `low` is two rows high; `line` is its head alone. */
  layout: 'full' | 'low' | 'line';
  /** Set in one column, where a card is as high as its content. */
  maxHeight?: number;
}

/** The room in a card, and its layout. In one column an empty one is a line, and figures have all the lines they need. */
function spaceOf(fit: CardFit, { view, h, grows }: { view: WidgetView; h: number; grows: boolean }): Space {
  const space: Space = { room: fit.roomOf(h), layout: fit.isLow(h) ? 'low' : 'full' };
  if (!grows) return space;
  if (view.state === 'empty') return { ...space, layout: 'line' };
  if (readOf(view).ready?.body.kind === 'figures') return { room: Infinity, layout: 'full' };
  return { ...space, maxHeight: fit.heightOf(h) };
}

export type { CardDef, Space, Under };
export { actOf, opensOf, readOf, spaceOf, timeText, underOf };
