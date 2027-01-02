// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small figures of the table views, drawn here so that a page on a phone has them too.
import type { ReactElement } from 'react';

const PATHS = {
  table: 'M3 5h18v14H3zM3 10h18M9 5v14',
  board: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v13h-4z',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5L19 7',
  filter: 'M4 6h16M7 12h10M10 18h4',
  sort: 'M8 9l4-4 4 4M8 15l4 4 4-4',
  group: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 010 10',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 000 10',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  title: 'M5 6h14M12 6v13',
  text: 'M4 6h16M4 12h16M4 18h10',
  number: 'M9 4L7 20M17 4l-2 16M4 9h16M3 15h16',
  checkbox: 'M4 4h16v16H4zM8 12l3 3 5-6',
  date: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  select: 'M12 4a8 8 0 100 16 8 8 0 000-16zM8 11l4 4 4-4',
  multi_select: 'M10 6h10M10 12h10M10 18h10M4 6h2M4 12h2M4 18h2',
  status: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 10a2 2 0 100 4 2 2 0 000-4z',
  url: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  unknown: 'M12 17h.01M9 9a3 3 0 115 2c-1 1-2 1-2 3',
} as const;

export type IconName = keyof typeof PATHS;

export const isIcon = (name: string): name is IconName => Object.hasOwn(PATHS, name);

export function Ico({ name, size = 14 }: Readonly<{ name: string; size?: number }>): ReactElement {
  return (
    <svg className="wbd-ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' || name === 'list' ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[isIcon(name) ? name : 'unknown']} />
    </svg>
  );
}
