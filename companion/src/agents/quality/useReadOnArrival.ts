// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

type Read = { supported: boolean; online: boolean; reload: (options: { cancelRefetch: boolean }) => unknown };

/**
 * The app keeps a read until an event of the computer says it is old, and no event says so of a branch, a verdict or a
 * landing rule: each is read again as what shows it comes up, and when `of` becomes another. `of` '': the read has nothing
 * to ask yet, and is left alone.
 */
export function useReadOnArrival({ supported, online, reload }: Read, of: string): void {
  useEffect(() => {
    if (of && supported && online) void reload({ cancelRefetch: false });
  }, [of, supported, online, reload]);
}
