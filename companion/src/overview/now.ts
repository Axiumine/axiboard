// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';

const EVERY_MS = 30_000;

/** The time while `isOn`, every half a minute; it is the right one again as soon as it is turned on. */
export function useNow(isOn: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isOn) return undefined;
    const tell = () => setNow(Date.now());
    tell();
    const timer = setInterval(tell, EVERY_MS);
    return () => clearInterval(timer);
  }, [isOn]);
  return now;
}
