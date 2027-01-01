// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text that scrolls: the box around a diff, a file, a Markdown document or a log, and its keys.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useKeys } from './hooks';
import { SidewaysContext, useSideways } from './sideways';

export interface ScrollProps {
  /** With the keyboard, the arrows, the page keys, j, k, g and G scroll; left and right for the long lines. */
  readonly focused: boolean;
  /** Keeps to the end while the user has not scrolled away from it. */
  readonly follow?: boolean | undefined;
  /** Long lines wrap: nothing stands off to the side, as where a yes waits for the end to be seen (guards.ts). */
  readonly wrap?: boolean | undefined;
  /** The scrollbox, for a component that scrolls it to a place of its own. */
  readonly box?: RefObject<ScrollBoxRenderable | null> | undefined;
  readonly children: ReactNode;
}

export function Scroll({ focused, follow = false, wrap = false, box: given, children }: ScrollProps): ReactNode {
  const own = useRef<ScrollBoxRenderable>(null);
  const box = given ?? own;
  const sideways = useSideways(box, wrap);
  // The arrows reach the long lines: a bar for it would take a row of the text, drawn even with nothing to scroll.
  useEffect(() => {
    if (box.current) box.current.horizontalScrollBar.visible = false;
  }, [box]);
  const by = (amount: number, unit?: 'viewport'): void => box.current?.scrollBy(amount, unit);
  const across = (amount: number): void => box.current?.scrollBy({ x: amount, y: 0 });
  const acrossKeys = [
    { key: 'left', label: 'sideways', run: () => across(-8) },
    { key: 'right', label: 'sideways', run: () => across(8) },
  ];
  useKeys(focused, [
    ...(wrap ? [] : acrossKeys),
    { key: 'up', label: 'scroll', run: () => by(-1) },
    { key: 'down', label: 'scroll', run: () => by(1) },
    { key: 'k', run: () => by(-1) },
    { key: 'j', run: () => by(1) },
    { key: 'pageup', run: () => by(-0.9, 'viewport') },
    { key: 'pagedown', run: () => by(0.9, 'viewport') },
    { key: 'home', run: () => box.current?.scrollTo(0) },
    { key: 'g', run: () => box.current?.scrollTo(0) },
    { key: 'end', run: () => box.current?.scrollTo(Number.POSITIVE_INFINITY) },
    { key: 'shift+g', run: () => box.current?.scrollTo(Number.POSITIVE_INFINITY) },
  ]);
  const sticky = follow ? { stickyScroll: true, stickyStart: 'bottom' as const } : {};
  return (
    <scrollbox ref={box} scrollX={!wrap} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} {...sticky}>
      <SidewaysContext.Provider value={sideways}>{children}</SidewaysContext.Provider>
    </scrollbox>
  );
}
