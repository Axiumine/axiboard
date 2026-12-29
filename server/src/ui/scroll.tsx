// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text that scrolls: the box around a diff, a file, a Markdown document or a log, and its keys.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { useKeys } from './hooks';

export interface ScrollProps {
  /** With the keyboard, the arrows, the page keys, j, k, g and G scroll. */
  readonly focused: boolean;
  /** Keeps to the end while the user has not scrolled away from it. */
  readonly follow?: boolean | undefined;
  readonly children: ReactNode;
}

export function Scroll({ focused, follow = false, children }: ScrollProps): ReactNode {
  const box = useRef<ScrollBoxRenderable>(null);
  const by = (amount: number, unit?: 'viewport'): void => box.current?.scrollBy(amount, unit);
  useKeys(focused, [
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
    <scrollbox ref={box} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} {...sticky}>
      {children}
    </scrollbox>
  );
}
