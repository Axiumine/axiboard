// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button at the top right of a card: the card takes the whole page, or
// gives it back.
import * as React from 'react';
import type { CardKey, Layout } from './layout-store';

const CARDS: Record<CardKey, string> = { mem: 'Memory', disk: 'Disk', graphs: 'Code graphs' };
const GROW = 'M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7';
const SHRINK = 'M4 14h6v6M10 14l-7 7M20 10h-6V4M14 10l7-7';

export function FillButton({ card, layout, onFill }: Readonly<{ card: CardKey; layout: Layout; onFill: (card: CardKey) => void }>): React.ReactElement {
  const full = layout.full === card;
  const button = React.useRef<HTMLButtonElement>(null);
  // The page was drawn around the card: the keyboard stays on the button that was pressed.
  React.useEffect(() => {
    if (layout.touched === card) button.current?.focus();
  }, [card, layout.touched, full]);
  const label = `${full ? 'Back to all' : 'Fill the page'}: ${CARDS[card]}`;
  return (
    <button
      ref={button}
      type="button"
      className="pm-fill"
      title={full ? 'Back to all (Esc)' : 'Fill the page'}
      aria-label={label}
      onClick={() => {
        onFill(card);
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={full ? SHRINK : GROW} />
      </svg>
    </button>
  );
}
