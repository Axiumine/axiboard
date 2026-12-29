// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages of a view. The ones under the page on screen stay as they are, out of sight and without the keyboard, so
// that going back finds the same tab and the same row.
import { useEffect, useRef, type ReactNode } from 'react';
import type { Pages } from './hooks';

export interface PageStackProps<P> {
  readonly pages: Pages<P>;
  readonly focused: boolean;
  /** `onTop` says the page is the one on screen, with the keyboard or without. */
  readonly children: (page: P, focused: boolean, onTop: boolean) => ReactNode;
}

export function PageStack<P>({ pages, focused, children }: PageStackProps<P>): ReactNode {
  const top = pages.stack.length - 1;
  return (
    <>
      {pages.stack.map((page, at) => (
        <box key={at} flexDirection="column" visible={at === top} {...(at === top ? { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 1 } : { height: 0 })}>
          {children(page, focused && at === top, at === top)}
        </box>
      ))}
    </>
  );
}

/** Calls `reload` when a page comes back on top: what was done above it may have changed what it lists. */
export function useReread(onTop: boolean, reload: () => void): void {
  const was = useRef(onTop);
  useEffect(() => {
    if (onTop && !was.current) reload();
    was.current = onTop;
  }, [onTop, reload]);
}
