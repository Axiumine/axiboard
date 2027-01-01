// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A box whose long lines go off to its side (scroll.tsx) is as wide as the widest of them, and what wraps would wrap at
// that width, past the window's right edge. What wraps takes the window's width from here instead.
import type { Renderable, ScrollBoxRenderable, TextRenderable } from '@opentui/core';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

type Box = RefObject<ScrollBoxRenderable | null>;

interface Sideways {
  readonly box: Box;
  /** The columns seen at once: 0 until they are known. */
  readonly width: number;
}

export const SidewaysContext = createContext<Sideways | null>(null);

/** What `box` tells those in it; none where its long lines wrap. At a new width it stands at its left edge again. */
export function useSideways(box: Box, wrap: boolean): Sideways | null {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const at = box.current;
    if (!at || wrap) return undefined;
    let seen = 0;
    const measure = (): void => {
      const now = at.viewport.width;
      if (now !== seen) at.scrollLeft = 0;
      seen = now;
      setWidth(now);
    };
    at.viewport.on('resize', measure);
    at.afterLayout(measure);
    return () => {
      at.viewport.off('resize', measure);
    };
  }, [box, wrap]);
  return useMemo(() => (wrap ? null : { box, width }), [box, width, wrap]);
}

/** The most `node` may take of the window: what is left from where it stands to the right edge. */
export function useRoom(node: RefObject<Renderable | null>): { readonly maxWidth?: number } {
  const sideways = useContext(SidewaysContext);
  const [room, setRoom] = useState<number>();
  useEffect(() => {
    const box = sideways?.box.current;
    if (!box || !sideways.width) return;
    box.afterLayout(() => {
      const at = node.current;
      if (at) setRoom(Math.max(1, sideways.width - (at.x - box.content.x)));
    });
  }, [sideways, node]);
  return room === undefined ? {} : { maxWidth: room };
}

/** Words that keep to the window's width, also beside a long line of code. */
export function Prose({ fg, children }: Readonly<{ fg: string; children: ReactNode }>): ReactNode {
  const node = useRef<TextRenderable>(null);
  const room = useRoom(node);
  return (
    <text ref={node} fg={fg} {...room}>
      {children}
    </text>
  );
}
