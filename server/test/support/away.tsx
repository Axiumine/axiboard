// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is drawn until ctrl+l, and anew after another: as a view that is left and come back to, as by Back.
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';

export function Away({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  const [away, setAway] = useState(false);
  useKeys(true, [{ key: 'ctrl+l', run: () => setAway((was) => !was) }]);
  return away ? <text>elsewhere</text> : children;
}
