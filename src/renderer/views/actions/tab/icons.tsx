// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The glyphs the Actions tab draws: Lucide's, as project-actions-view.js's
// ACT_ICONS and projects-view.js's PICONS write them, kept as the same markup
// strings and turned into React elements, so the DOM is the legacy one.
import * as React from 'react';
import { present } from '../../../../common/present';

type Attrs = Record<string, string>;
type Shape = { tag: string; attrs: Attrs };

const camel = (name: string): string => (name.startsWith('aria-') ? name : name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()));

/** The shapes of an inner-SVG string (`<path d="..."/>` and friends). */
function shapes(markup: string): Shape[] {
  const out: Shape[] = [];
  // No value of a glyph holds a "<": stopping there keeps the search from reading the rest again at each tag.
  for (const m of markup.matchAll(/<(\w+)\s([^<>]*)\/>/g)) {
    const attrs: Attrs = {};
    // The glyphs are written here: between quotes is a value, and the word before it is its name and "=".
    const parts = present(m[2], 'attributes of a shape').split('"');
    for (let i = 1; i < parts.length; i += 2)
      attrs[
        present(
          present(parts[i - 1], 'text before a value')
            .split(/\s/)
            .at(-1),
          'name of an attribute',
        ).slice(0, -1)
      ] = present(parts[i], 'value of an attribute');
    out.push({ tag: present(m[1], 'tag of a shape'), attrs });
  }
  return out;
}

export type IconFn = (size?: number) => React.ReactElement;

interface IconOpts {
  fill?: string;
  spin?: boolean;
  stroke?: string;
  strokeWidth?: string;
  linecap?: boolean;
  linejoin?: boolean;
  ariaHidden?: boolean;
}

export function icon(markup: string, defaultSize: number, opts: IconOpts = {}): IconFn {
  const list = shapes(markup);
  const { fill = 'none', spin = false, strokeWidth = '2', linecap = true, linejoin = true, ariaHidden = true } = opts;
  return (size = defaultSize) => {
    const props: Record<string, string | number> = { width: size, height: size, viewBox: '0 0 24 24', fill };
    if (fill !== 'currentColor' || opts.stroke) {
      props.stroke = 'currentColor';
      props.strokeWidth = strokeWidth;
    }
    if (linecap) props.strokeLinecap = 'round';
    if (linejoin) props.strokeLinejoin = 'round';
    if (ariaHidden) props['aria-hidden'] = 'true';
    if (spin) props.className = 'act-spin';
    return React.createElement('svg', props, ...list.map((s, i) => React.createElement(s.tag, { key: i, ...Object.fromEntries(Object.entries(s.attrs).map(([k, v]) => [camel(k), v])) })));
  };
}

/** Lucide's glyphs for a run's state, the way GitHub's octicons draw them (ACT_ICONS). */
const act = (markup: string, opts: { fill?: string; spin?: boolean } = {}): IconFn => icon(markup, 14, opts);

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
  workflow: act('<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>'),
  play: act('<polygon points="6 3 20 12 6 21 6 3"/>'),
  stop: act('<rect x="6" y="6" width="12" height="12" rx="1"/>'),
  calendar: act('<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>'),
  timer: act('<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>'),
  globe: act('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>'),
  database: act('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>'),
  rocket: act(
    '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
  ),
  server: act('<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>'),
  shield: act('<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>'),
  chart: act('<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>'),
  gauge: act('<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>'),
  lock: act('<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  menu: act('<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>'),
  file: act('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'),
} satisfies Record<string, IconFn>;

/** The few of projects-view.js's PICONS the tab uses. */
export const PICONS = {
  refresh: icon('<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17"/>', 14),
  chevronDown: icon('<path d="m6 9 6 6 6-6"/>', 11, { strokeWidth: '2.2', ariaHidden: false }),
  back: icon('<path d="m15 18-6-6 6-6"/>', 13, { strokeWidth: '2.2', ariaHidden: false }),
  dots: icon('<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>', 14, { fill: 'currentColor', linecap: false, linejoin: false, ariaHidden: false }),
  check: icon('<path d="M20 6 9 17l-5-5"/>', 14, { strokeWidth: '2.2', ariaHidden: false }),
  search: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 13, { linejoin: false, ariaHidden: false }),
  x: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 12, { strokeWidth: '2.2', linejoin: false, ariaHidden: false }),
};
