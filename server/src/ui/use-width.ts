// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How wide the box a view draws in is, to fit bars and columns to it.
import type { BoxRenderable } from '@opentui/core';
import { useRef, useState, type RefObject } from 'react';

export interface Width {
  /** For the box that is measured. */
  readonly ref: RefObject<BoxRenderable | null>;
  readonly width: number;
  /** For its onSizeChange. */
  readonly measure: () => void;
}

export function useWidth(initial = 80): Width {
  const ref = useRef<BoxRenderable>(null);
  const [width, setWidth] = useState(initial);
  const measure = (): void => {
    if (ref.current && ref.current.width > 0) setWidth(ref.current.width);
  };
  return { ref, width, measure };
}
