// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Task Manager is laid out, as on the desktop: the memory and the disk
// cards, always there; the table under them (the sessions' RAM or the code
// graphs), or with Merge views both, each under its card; or one card alone
// over the whole page. The table and the merge are kept between runs.

import { create } from 'zustand';

import { loadPrefs, savePrefs } from '@/store/prefs';

export type TableView = 'ram' | 'disk';
export type Card = 'memory' | 'disk' | 'graphs';
/** What the page is made of; the graphs' card comes with its list. */
export type Part = Card | 'views' | 'ram';

export type Page = {
  view: TableView;
  merged: boolean;
  /** The card that fills the page. */
  full: Card | null;
};

const KEY = 'taskManager.page.v1';

/** The saved choices, whatever was saved. */
export function pageFrom(saved: unknown): Pick<Page, 'view' | 'merged'> {
  const value = (saved && typeof saved === 'object' ? saved : {}) as { view?: unknown; merged?: unknown };
  return { view: value.view === 'disk' ? 'disk' : 'ram', merged: value.merged === true };
}

/** The parts of the page from top to bottom, each row with its columns. */
export function rowsOf({ view, merged, full }: Page, wide: boolean): Part[][] {
  if (full) return [[full]];
  const table: Part = view === 'disk' ? 'graphs' : 'ram';
  if (wide) return [['memory', 'disk'], ['views'], merged ? ['ram', 'graphs'] : [table]];
  return merged ? [['views'], ['memory'], ['ram'], ['disk'], ['graphs']] : [['memory'], ['disk'], ['views'], [table]];
}

type Store = Page & {
  show(change: Partial<Pick<Page, 'view' | 'merged'>>): void;
  /** Give the page to a card, or back to all of them. */
  fill(card: Card): void;
};

export const useTaskManagerPage = create<Store>((set, get) => ({
  ...pageFrom(loadPrefs()[KEY]),
  full: null,
  show: (change) => {
    set(change);
    const { view, merged } = get();
    savePrefs({ [KEY]: { view, merged } });
  },
  fill: (card) => set({ full: get().full === card ? null : card }),
}));
