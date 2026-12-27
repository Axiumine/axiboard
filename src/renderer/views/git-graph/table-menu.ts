// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entries of the toolbar's "•••" menu, which shows and fills the table's first column. table.tsx says what
// each entry does.
import { FICONS } from '../files-common/icons';

/** An entry of the menu the page's showContextMenu draws. */
export interface GgMenuItem {
  label?: string;
  icon?: string;
  head?: string;
  sep?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

/** What the menu reads of the ticks, and what its entries do. */
export interface GgSelectionActions {
  /** The ticked commits still loaded. */
  count: number;
  enable: () => void;
  selectAll: () => void;
  deselectAll: () => void;
  invert: () => void;
  cancel: () => void;
}

/**
 * Enable Selection shows the first column; then Select All (the loaded commits,
 * or the ones found while searching), Deselect All, Invert Selection and Cancel
 * Selection, which hides the column and unticks.
 */
export function gitGraphSelectionEntries(selecting: boolean, actions: GgSelectionActions): GgMenuItem[] {
  if (!selecting) return [{ label: 'Enable Selection', icon: FICONS.select(14), onClick: actions.enable }];
  return [
    { head: `${actions.count} selected` },
    { label: 'Select All', onClick: actions.selectAll },
    { label: 'Deselect All', disabled: !actions.count, onClick: actions.deselectAll },
    { label: 'Invert Selection', onClick: actions.invert },
    { sep: true },
    { label: 'Cancel Selection', onClick: actions.cancel },
  ];
}
