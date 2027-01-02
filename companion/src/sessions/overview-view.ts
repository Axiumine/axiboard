// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The View menu of the Session Overview on a wide screen, as the desktop's: how many columns and rows fit the page or how large a
// card is, and whether the groups are sections or carousels, which way these go and whether their cards share the room or
// scroll. Kept on this device.
import { create } from 'zustand';

import { loadPrefs, savePrefs } from '@/store/prefs';
import { CARD_GAP, CARD_HEIGHT, CARD_MIN_WIDTH, cardWidth, columnsFor } from './overview-layout';

/** 0 is Auto: as many columns as fit, cards of their own size. */
export type OverviewView = {
  columns: number;
  rows: number;
  cardWidth: number;
  cardHeight: number;
  carousels: boolean;
  /** Carousels one under another, each going across; or side by side, each going down. */
  axis: 'across' | 'down';
  /** The cards of a carousel share its room; else they keep their size and scroll. */
  fit: boolean;
};

export const COLUMN_CHOICES = [0, 1, 2, 3, 4] as const;
export const ROW_CHOICES = [0, 1, 2, 3] as const;
/** What a size may be, as on the desktop. */
export const SIZES = { cardWidth: { least: 320, most: 1600 }, cardHeight: { least: 200, most: 1200 } } as const;
/** How much a press makes a card larger or smaller. */
const SIZE_STEP = 40;
/** The narrowest a card of a carousel whose cards share its room is drawn: past that, it scrolls after all. */
const SHARED_LEAST = 160;

/** As it is before anything is chosen. */
export const NO_CHOICE: OverviewView = { columns: 0, rows: 0, cardWidth: 0, cardHeight: 0, carousels: false, axis: 'across', fit: false };
/** What "Reset view" puts back: how large the cards are, and not how the groups look, as on the desktop. */
export const OWN_SIZES: Partial<OverviewView> = { columns: 0, rows: 0, cardWidth: 0, cardHeight: 0 };

const within = (value: unknown, least: number, most: number): number => (typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most ? value : 0);

export function parseOverviewView(value: unknown): OverviewView {
  const saved = (value ?? {}) as Partial<OverviewView>;
  return {
    columns: within(saved.columns, 1, 4),
    rows: within(saved.rows, 1, 3),
    cardWidth: within(saved.cardWidth, SIZES.cardWidth.least, SIZES.cardWidth.most),
    cardHeight: within(saved.cardHeight, SIZES.cardHeight.least, SIZES.cardHeight.most),
    carousels: saved.carousels === true,
    axis: saved.axis === 'down' ? 'down' : 'across',
    fit: saved.fit === true,
  };
}

export const useOverviewView = create<{ view: OverviewView | null; change: (patch: Partial<OverviewView>) => void }>((set, get) => ({
  view: null,
  change: (patch) => {
    const view = { ...(get().view ?? parseOverviewView(loadPrefs().overviewView)), ...patch };
    savePrefs({ overviewView: view });
    set({ view });
  },
}));

/** The size after a press of + or −: from the one chosen, or from the card's own. */
export function steppedSize(key: keyof typeof SIZES, chosen: number, direction: 1 | -1): number {
  const own = key === 'cardWidth' ? CARD_MIN_WIDTH : CARD_HEIGHT;
  const next = chosen ? chosen + direction * SIZE_STEP : own + direction * SIZE_STEP;
  return Math.max(SIZES[key].least, Math.min(SIZES[key].most, next));
}

/** How the page draws: its columns, and each card's size. A number of columns or rows says the size; else the size chosen does. */
export function overviewShape(view: OverviewView, width: number, height: number): { columns: number; width: number; cardHeight: number } {
  const columns = view.columns || columnsFor(width, view.cardWidth || undefined);
  const size = view.cardWidth && !view.columns ? Math.min(view.cardWidth, Math.max(0, width)) : cardWidth(width, columns);
  const cardHeight = view.rows && height > 0 ? Math.max(SIZES.cardHeight.least, Math.floor(height / view.rows) - CARD_GAP) : view.cardHeight || CARD_HEIGHT;
  return { columns, width: size, cardHeight };
}

/** The length of each of `count` cards that share a carousel `room` long, which is their width across and their height down. */
export function sharedLength(room: number, count: number, axis: OverviewView['axis']): number {
  const least = axis === 'across' ? SHARED_LEAST : SIZES.cardHeight.least;
  return Math.max(least, cardWidth(room, Math.max(1, count)));
}
