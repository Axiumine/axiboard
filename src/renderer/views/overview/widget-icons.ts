// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The figure of each icon a widget can name (shared/src/overview/types.ts, IconName): the app's own where it has one
// (ui/icons.ts), else one of Lucide's, as those are.
import type { Body, IconName } from '../../../../shared/src/overview/types';
import { PICONS } from '../../ui/icons';
import { PR_ICONS } from '../pull-requests/list-helpers';

const SIZE = 14;

const lucide = (paths: string): string =>
  `<svg width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

/** `dot` has none: the stylesheet draws it. */
export const WIDGET_ICONS: Readonly<Record<Exclude<IconName, 'dot'>, string>> = {
  session: PICONS.terminal(SIZE),
  question: lucide('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>'),
  check: PICONS.check(SIZE),
  cross: PICONS.x(SIZE),
  clock: PICONS.clock(SIZE),
  play: PICONS.play(SIZE),
  pause: lucide('<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>'),
  branch: PICONS.branch(SIZE),
  pull: PR_ICONS.open(SIZE),
  merge: PR_ICONS.merged(SIZE),
  issue: lucide('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1"/>'),
  file: PICONS.file(SIZE),
  folder: PICONS.folder(SIZE),
  commit: lucide('<circle cx="12" cy="12" r="3"/><path d="M3 12h6"/><path d="M15 12h6"/>'),
  tree: PICONS.tree(SIZE),
  job: lucide('<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>'),
  money: lucide('<circle cx="12" cy="12" r="10"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 18V6"/>'),
  tool: lucide('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/>'),
  server: lucide('<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>'),
  shield: lucide('<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>'),
  graph: lucide('<path d="m10.586 5.414-5.172 5.172"/><path d="m18.586 13.414-5.172 5.172"/><path d="M6 12h12"/><circle cx="12" cy="20" r="2"/><circle cx="12" cy="4" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="4" cy="12" r="2"/>'),
  phase: lucide('<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>'),
  todo: lucide('<rect width="18" height="18" x="3" y="3" rx="2"/>'),
  note: PICONS.note(SIZE),
  github: lucide('<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>'),
  gitlab: lucide('<path d="m22 13.29-3.33-10a.42.42 0 0 0-.14-.18.38.38 0 0 0-.22-.11.39.39 0 0 0-.23.07.42.42 0 0 0-.14.18l-2.26 6.67H8.32L6.1 3.26a.42.42 0 0 0-.1-.18.38.38 0 0 0-.26-.08.39.39 0 0 0-.23.07.42.42 0 0 0-.14.18L2 13.29a.74.74 0 0 0 .27.83L12 21l9.69-6.88a.71.71 0 0 0 .31-.83Z"/>'),
};

/** What could not be read. */
export const TROUBLE_ICON = lucide('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>');

/** The shapes of what a widget shows, for the catalogue; one of its own is a pointer. */
export const KIND_ICONS: Readonly<Record<Body['kind'], string>> = {
  rows: lucide('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>'),
  figures: lucide('<path d="M4 9h16"/><path d="M4 15h16"/><path d="M10 3 8 21"/><path d="m16 3-2 18"/>'),
  bars: lucide('<path d="M3 5h16"/><path d="M3 12h10"/><path d="M3 19h13"/>'),
  strip: lucide('<rect width="4" height="8" x="2" y="8"/><rect width="4" height="8" x="10" y="8"/><rect width="4" height="8" x="18" y="8"/>'),
  text: lucide('<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h9"/>'),
  own: lucide('<path d="m4 4 7.07 17 2.51-7.39L21 11.07z"/>'),
};

export const EDIT_ICONS = {
  undo: lucide('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: lucide('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
};
