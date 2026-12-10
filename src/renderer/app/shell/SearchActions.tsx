// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar under the search box (#search-actions) in React (R23b): the count of
// what the search shows, "N left out" to bring them back, and Stop for the
// running ones. sidebar-controls.ts (updateSearchActions) works out what to
// show and puts it in searchActionsView; Containers draws this component where
// index.html's static markup was, with the same ids, attributes and
// whitespace text.
import { searchActionsView } from './search-actions-view';
import { useValue } from '../../state/useStore';

export function SearchActions() {
  const { barHidden, details } = useValue(searchActionsView);
  return (
    <div id="search-actions" hidden={barHidden}>
      {'\n      '}
      <span id="search-actions-count">{details ? details.count : null}</span>
      {'\n      '}
      <button id="search-restore-btn" type="button" hidden={details ? details.restoreHidden : true} title={details?.restoreTitle}>
        {details ? details.restoreText : null}
      </button>
      {'\n      '}
      <button id="search-stop-btn" type="button" disabled={details ? details.stopDisabled : undefined} title={details?.stopTitle}>
        {details ? details.stopText : null}
      </button>
      {'\n    '}
    </div>
  );
}
