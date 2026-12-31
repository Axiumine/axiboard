// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a list whose drawer is open.
import { useState } from 'react';

export interface Drawers {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
}

export function useDrawers(): Drawers {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string): void => {
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  return { isOpen: (id) => open.has(id), toggle };
}
