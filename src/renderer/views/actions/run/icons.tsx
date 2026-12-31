// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The glyphs the run pages draw: Lucide's, as project-actions-view.js's
// ACT_ICONS and projects-view.js's PICONS write them, kept as the same markup
// strings and turned into React elements, so the DOM is the legacy one. The
// ones the Actions tab draws too are the tab's (tab/icons.tsx); these are the run pages' own.
import * as React from 'react';
import type { RunStateInfo } from '../../../../../shared/src/actions-model';
import { ACT_ICONS as TAB_ACT_ICONS, PICONS as TAB_PICONS, icon } from '../tab/icons';
import type { IconFn } from '../tab/icons';

export type { IconFn };

export const ACT_ICONS = {
  ...TAB_ACT_ICONS,
  download: icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>', 14),
} satisfies Record<string, IconFn>;

/** The few of projects-view.js's PICONS the run pages use. */
export const PICONS = {
  ...TAB_PICONS,
  chevronRight: icon('<path d="m9 6 6 6-6 6"/>', 11, { strokeWidth: '2.5', ariaHidden: false }),
  trash: icon('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>', 14, { ariaHidden: false }),
  link: icon('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', 14, { ariaHidden: false }),
  panel: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6.5 6.5h.01"/><path d="M9 6.5h.01"/>', 14, { ariaHidden: false }),
  popOut: icon('<path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>', 14, { ariaHidden: false }),
  globe: icon('<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>', 14, { ariaHidden: false }),
  gear: icon(
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 13a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V19a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h.1a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
    14,
    { ariaHidden: false },
  ),
};

/** A state's icon, coloured by its bucket, with its words for a screen reader (actStateIcon). */
export function StateIcon({ state, size = 14 }: Readonly<{ state: RunStateInfo | null; size?: number }>): React.ReactElement {
  const s = state || { bucket: 'queued' as const, label: '', a11y: '' };
  // A bucket a newer GitHub names has no icon of its own.
  const icons: Partial<Record<string, IconFn>> = ACT_ICONS;
  const make: IconFn = icons[s.bucket] || ACT_ICONS.queued;
  return (
    <span className={`act-state act-state--${s.bucket}`} title={s.label} role="img" aria-label={s.a11y || s.label}>
      {make(size)}
    </span>
  );
}
