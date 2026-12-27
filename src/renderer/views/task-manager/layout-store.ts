// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Task Manager is laid out: the table under the cards (the memory's or
// the disk's), both at once, each under its card, or one card alone over the
// whole page. The table and the merge are remembered, in both of its windows.

export type TableView = 'ram' | 'disk';
export type CardKey = 'mem' | 'disk' | 'graphs';

export type Layout = {
  view: TableView;
  merged: boolean;
  /** The card that fills the page. */
  full: CardKey | null;
  /** The card whose button was pressed last: the keyboard stays on it when the page changes around it. */
  touched: CardKey | null;
};

const KEY = 'taskManagerLayout';

function saved(): Pick<Layout, 'view' | 'merged'> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { view?: unknown; merged?: unknown };
    return { view: value.view === 'disk' ? 'disk' : 'ram', merged: value.merged === true };
  } catch {
    // not ours: the first layout
    return { view: 'ram', merged: false };
  }
}

export class LayoutStore {
  private layout: Layout = { ...saved(), full: null, touched: null };
  private readonly draw: () => void;

  constructor(draw: () => void) {
    this.draw = draw;
  }

  snapshot(): Layout {
    return this.layout;
  }

  show(change: Partial<Pick<Layout, 'view' | 'merged'>>): void {
    this.layout = { ...this.layout, ...change };
    const { view, merged } = this.layout;
    localStorage.setItem(KEY, JSON.stringify({ view, merged }));
    this.draw();
  }

  /** Have the RAM table on the page; false when it is there already. */
  toRam(): boolean {
    const { full, merged, view } = this.layout;
    if (!full && (merged || view === 'ram')) return false;
    this.layout = { ...this.layout, full: null };
    this.show(merged ? {} : { view: 'ram' });
    return true;
  }

  /** Give the page to a card, or back to all of them. */
  fill(card: CardKey): void {
    this.layout = { ...this.layout, full: this.layout.full === card ? null : card, touched: card };
    this.draw();
  }

  /** Back from the card that fills the page; false when none does. */
  back(): boolean {
    const { full } = this.layout;
    if (full) this.fill(full);
    return full !== null;
  }
}
