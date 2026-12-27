// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The size of the Session Overview's cards (overview.ts) for the space the page has.
import { present } from '../../../common/present';
import { OV_GAP, OV_GROUP_GAP, OV_MIN_CARD_HEIGHT, outer, ovState, vars } from './overview-state';
import type { DrawnLayout } from './overview-types';
import type { OverviewGeometry, OverviewLayout } from './session-overview-model';

/** The space of `.ov-cards`, and what a group's header takes of it. */
interface Space {
  width: number;
  height: number;
  headerHeight: number;
  /** A group's header, and the gap under it when its cards show. */
  header: number;
  count: number;
}

type Sizes = Pick<OverviewGeometry, 'cols' | 'rows' | 'cardWidth' | 'cardHeight'>;

function spaceOf(el: HTMLElement, drawn: DrawnLayout): Space | null {
  const style = getComputedStyle(el);
  const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  if (width <= 0 || height <= 0) return null;
  const headerHeight = drawn.grouped ? el.querySelector<HTMLElement>('.ov-group-header')?.offsetHeight || 0 : 0;
  const header = drawn.grouped ? headerHeight + OV_GROUP_GAP : 0;
  const count = drawn.shown.reduce((n, item) => n + item.cards.length, 0);
  return { width, height, headerHeight, header, count };
}

// The page holds every card it has, headers included: its rows share what
// the headers leave. The gaps between groups count as gaps between rows; a
// collapsed group adds one, and no gap under its header.
function fitSizes(prefs: OverviewLayout, drawn: DrawnLayout, { width, height, headerHeight, header, count }: Space): Sizes {
  const rowsUsed = drawn.grouped
    ? Math.max(
        1,
        drawn.shown.reduce((n, item) => n + Math.ceil(item.cards.length / prefs.cols), 0),
      )
    : prefs.rows;
  const space = drawn.shown.reduce((left, item) => left - (item.collapsed ? headerHeight + OV_GAP : header), height);
  const geometry = outer.layoutGeometry({ ...prefs, rows: rowsUsed }, { width, height: space, count, gap: OV_GAP });
  return { cols: prefs.cols, rows: prefs.rows, cardHeight: Math.max(OV_MIN_CARD_HEIGHT, geometry.cardHeight), cardWidth: geometry.cardWidth };
}

function scrollSizes(prefs: OverviewLayout, { width, height, header, count }: Space): Sizes {
  const across = prefs.mode === 'grid-across' || prefs.mode === 'columns';
  const geometry = outer.layoutGeometry(prefs, { width, height: across ? height - header : height, count, gap: OV_GAP });
  return { cols: geometry.cols, rows: geometry.rows, cardWidth: geometry.cardWidth, cardHeight: Math.max(OV_MIN_CARD_HEIGHT, geometry.cardHeight) };
}

function sizesOf(prefs: OverviewLayout, drawn: DrawnLayout, space: Space): Sizes {
  // Carousels keep the card size; with Fit their cards share the carousel instead (CSS).
  if (drawn.carousels) return prefs;
  if (prefs.mode === 'grid-fit') return fitSizes(prefs, drawn, space);
  return scrollSizes(prefs, space);
}

/** The cards' size for the space the page has now (CSS variables on .ov-cards). */
export function layoutSessionOverview(): void {
  const el = ovState.cardsEl;
  const drawn = ovState.layout;
  if (!el || !drawn) return;
  const prefs = present(vars.prefs, 'page choices').layout;
  const space = spaceOf(el, drawn);
  if (!space) return;
  const { cols, rows, cardWidth, cardHeight } = sizesOf(prefs, drawn, space);
  el.style.setProperty('--ov-cols', String(Math.max(1, cols)));
  el.style.setProperty('--ov-rows', String(Math.max(1, rows)));
  el.style.setProperty('--ov-card-w', `${Math.max(1, cardWidth)}px`);
  el.style.setProperty('--ov-card-h', `${cardHeight}px`);
}
