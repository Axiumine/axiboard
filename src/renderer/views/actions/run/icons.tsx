// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The glyphs the run pages draw: Lucide's, as project-actions-view.js's
// ACT_ICONS and projects-view.js's PICONS write them, kept as the same markup
// strings and turned into React elements, so the DOM is the legacy one.
import * as React from 'react';
import type { RunStateInfo } from '../../../../../shared/src/actions-model';

type Attrs = Record<string, string>;
type Shape = { tag: string; attrs: Attrs };

const camel = (name: string): string => name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());

function shapes(markup: string): Shape[] {
  const out: Shape[] = [];
  for (const m of markup.matchAll(/<(\w+)\s+([^>]*?)\/>/g)) {
    const attrs: Attrs = {};
    for (const a of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    out.push({ tag: m[1], attrs });
  }
  return out;
}

export type IconFn = (size?: number) => React.ReactElement;

interface IconOpts { fill?: string; spin?: boolean; strokeWidth?: string; linecap?: boolean; linejoin?: boolean; ariaHidden?: boolean }

function icon(markup: string, defaultSize: number, opts: IconOpts = {}): IconFn {
  const list = shapes(markup);
  const { fill = 'none', spin = false, strokeWidth = '2', linecap = true, linejoin = true, ariaHidden = true } = opts;
  return (size = defaultSize) => {
    const props: Record<string, string | number> = { width: size, height: size, viewBox: '0 0 24 24', fill };
    if (fill !== 'currentColor') { props.stroke = 'currentColor'; props.strokeWidth = strokeWidth; }
    if (linecap) props.strokeLinecap = 'round';
    if (linejoin) props.strokeLinejoin = 'round';
    if (ariaHidden) props['aria-hidden'] = 'true';
    if (spin) props.className = 'act-spin';
    return React.createElement('svg', props, ...list.map((s, i) => React.createElement(s.tag, { key: i, ...Object.fromEntries(Object.entries(s.attrs).map(([k, v]) => [camel(k), v])) })));
  };
}

const act = (markup: string, opts: IconOpts = {}): IconFn => icon(markup, 14, opts);

export const ACT_ICONS = {
  success: act('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  failure: act('<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>'),
  cancelled: act('<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>'),
  skipped: act('<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>'),
  neutral: act('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12h8"/>'),
  running: act('<path d="M21 12a9 9 0 1 1-6.22-8.56"/>', { spin: true }),
  queued: act('<circle cx="12" cy="12" r="4" fill="currentColor"/>'),
  waiting: act('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
  info: act('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
  action: act('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
  stop: act('<rect x="6" y="6" width="12" height="12" rx="1"/>'),
  download: act('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>'),
} satisfies Record<string, IconFn>;

/** The few of projects-view.js's PICONS the run pages use. */
export const PICONS = {
  refresh: icon('<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17"/>', 14),
  chevronDown: icon('<path d="m6 9 6 6 6-6"/>', 11, { strokeWidth: '2.2', ariaHidden: false }),
  chevronRight: icon('<path d="m9 6 6 6-6 6"/>', 11, { strokeWidth: '2.5', ariaHidden: false }),
  back: icon('<path d="m15 18-6-6 6-6"/>', 13, { strokeWidth: '2.2', ariaHidden: false }),
  dots: icon('<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>', 14, { fill: 'currentColor', linecap: false, linejoin: false, ariaHidden: false }),
  check: icon('<path d="M20 6 9 17l-5-5"/>', 14, { strokeWidth: '2.2', ariaHidden: false }),
  trash: icon('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>', 14, { ariaHidden: false }),
  link: icon('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', 14, { ariaHidden: false }),
  panel: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6.5 6.5h.01"/><path d="M9 6.5h.01"/>', 14, { ariaHidden: false }),
  popOut: icon('<path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>', 14, { ariaHidden: false }),
  globe: icon('<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>', 14, { ariaHidden: false }),
  search: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 13, { linejoin: false, ariaHidden: false }),
  x: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 12, { strokeWidth: '2.2', linejoin: false, ariaHidden: false }),
  gear: icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 13a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V19a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h.1a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>', 14, { ariaHidden: false }),
};

/** A state's icon, coloured by its bucket, with its words for a screen reader (actStateIcon). */
export function StateIcon({ state, size = 14 }: { state: RunStateInfo | null; size?: number }): React.ReactElement {
  const s = state || { bucket: 'queued' as const, label: '', a11y: '' };
  const make: IconFn = ACT_ICONS[s.bucket as keyof typeof ACT_ICONS] || ACT_ICONS.queued;
  return (
    <span className={`act-state act-state--${s.bucket}`} title={s.label} role="img" aria-label={s.a11y || s.label}>
      {make(size)}
    </span>
  );
}
