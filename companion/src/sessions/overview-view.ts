// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The View menu of the Session Overview on a wide screen, as the desktop's: how many columns, how many rows fit the page, and
// whether each group is a grid or one row that scrolls sideways (a carousel). Kept on this device.
import { create } from 'zustand';

import { loadPrefs, savePrefs } from '@/store/prefs';
import { CARD_GAP, CARD_HEIGHT, columnsFor } from './overview-layout';

/** 0 is Auto: as many columns as fit, cards of their own height. */
export type OverviewView = { columns: number; rows: number; carousels: boolean };

export const COLUMN_CHOICES = [0, 1, 2, 3, 4] as const;
export const ROW_CHOICES = [0, 1, 2, 3] as const;
/** The lowest a card can be and still show some of its terminal. */
const LOWEST = 200;

/** As it is before anything is chosen. */
export const NO_CHOICE: OverviewView = { columns: 0, rows: 0, carousels: false };

const countOf = (value: unknown, most: number): number => (typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= most ? value : 0);

export function parseOverviewView(value: unknown): OverviewView {
  const saved = (value ?? {}) as Partial<OverviewView>;
  return { columns: countOf(saved.columns, 4), rows: countOf(saved.rows, 3), carousels: saved.carousels === true };
}

export const useOverviewView = create<{ view: OverviewView | null; change: (patch: Partial<OverviewView>) => void }>((set, get) => ({
  view: null,
  change: (patch) => {
    const view = { ...(get().view ?? parseOverviewView(loadPrefs().overviewView)), ...patch };
    savePrefs({ overviewView: view });
    set({ view });
  },
}));

/** How the page draws: its columns, and each card's height. */
export function overviewShape(view: OverviewView, width: number, height: number): { columns: number; cardHeight: number } {
  const columns = view.columns || columnsFor(width);
  const cardHeight = view.rows && height > 0 ? Math.max(LOWEST, Math.floor(height / view.rows) - CARD_GAP) : CARD_HEIGHT;
  return { columns, cardHeight };
}
