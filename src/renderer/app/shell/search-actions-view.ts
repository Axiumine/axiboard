// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search actions bar's state (R23b): what sidebar-controls.ts's
// updateSearchActions works out, and SearchActions.tsx draws. Kept apart from
// the component so a classic-script test of sidebar-controls can read it
// without React.
import { ObservableValue } from '../../state/observable';

/** What the bar shows while a search is on (the text each element last got). */
export interface SearchActionsDetails {
  /** #search-actions-count: "3 sessions". */
  count: string;
  /** #search-restore-btn: hidden while nothing was left out. */
  restoreHidden: boolean;
  /** "2 left out". */
  restoreText: string;
  restoreTitle: string;
  /** #search-stop-btn: disabled while no shown session is running. */
  stopDisabled: boolean;
  stopText: string;
  stopTitle: string;
}

export interface SearchActionsView {
  /** #search-actions hidden (index.html starts it so). */
  barHidden: boolean;
  /** The children's last text; null until the first search (empty elements, no titles). A search that ends only hides the bar and keeps these. */
  details: SearchActionsDetails | null;
}

export const searchActionsView = new ObservableValue<SearchActionsView>({ barHidden: true, details: null });
