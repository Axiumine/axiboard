// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view was opened to show (its target's `focusOn`) is followed once: coming back to the view does not ask again,
// and what the person did since stays.
import { useEffect } from 'react';

const followed = new WeakSet<object>();

/** Calls `take` with what is wanted of `focusOn`, once it is there: undefined while there is nothing to follow. */
export function useFollowOnce<T>(focusOn: object | undefined, wanted: T | undefined, take: (wanted: T) => void): void {
  useEffect(() => {
    if (!focusOn || wanted === undefined || followed.has(focusOn)) return;
    followed.add(focusOn);
    take(wanted);
  }, [focusOn, wanted]); // eslint-disable-line react-hooks/exhaustive-deps -- what is wanted is taken when it comes
}
