// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a repaint of a region of the Pull Requests view means for what is under
// it. The legacy view replaced the HTML of a region, so every field, button
// and open <details> under it started over; here the markup under a region is
// reconciled (the same nodes, drawn again) and only what keeps a state of its
// own that the legacy repaint reset (a typed text, a busy button, an open diff,
// a field's value) is made new, by the key <Fresh> gives it: the region's
// stamp, which changes at every repaint of the region.
import { createContext, Fragment, useContext } from 'react';
import type { ReactElement, ReactNode } from 'react';

const PaintStampContext = createContext<string | number>(0);

/** What is under it was painted as `stamp`: a new stamp is a new paint. */
export function PaintStamp({ stamp, children }: Readonly<{ stamp: string | number; children: ReactNode }>): ReactElement {
  return <PaintStampContext.Provider value={stamp}>{children}</PaintStampContext.Provider>;
}

/** The stamp of the paint this is drawn in (0 outside a region: rendered alone, as markup). */
export const usePaintStamp = (): string | number => useContext(PaintStampContext);

/** Its children start over at every repaint of the region around it (an editor, a busy button, a field). */
export function Fresh({ children }: Readonly<{ children: ReactNode }>): ReactElement {
  return <Fragment key={usePaintStamp()}>{children}</Fragment>;
}
