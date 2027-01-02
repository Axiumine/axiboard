// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// icons.tsx — the drawings of the board's buttons and rows: lines on a square of 24.
import type { ReactElement } from 'react';

const circle = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;

const PATHS = {
  select: 'M5 3l14 7-6 2-3 6z',
  hand: 'M7 12V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v6V9a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7c-3 0-4-1-6-4l-2-4c1-1.500 2-1 3 0z',
  sticky: 'M5 4h14v10l-5 6H5zM19 14h-5v6',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  shape: `M4 20l5-9 5 9zM14 4h6v6h-6z${circle(7, 6, 3)}`,
  connector: `${circle(5, 19, 2)}${circle(19, 5, 2)}M7 19c8 0 2-14 10-14`,
  frame: 'M8 3v18M16 3v18M3 8h18M3 16h18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6',
  fit: 'M8 4H4v4M16 4h4v4M20 16v4h-4M4 16v4h4',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  search: `${circle(11, 11, 6)}M20 20l-4.500-4.500`,
  history: 'M4 12a8 8 0 1 0 2.500-5.800L4 8M4 4v4h4M12 8v5l3 2',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 13l5-5 5 5M5 4h14',
  more: `${circle(5, 12, 1)}${circle(12, 12, 1)}${circle(19, 12, 1)}`,
  list: 'M4 5h8M8 12h12M8 19h12M4 5v14h2M4 12h2',
  chevron: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.500-2',
  eye: `M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z${circle(12, 12, 2.5)}`,
  hidden: 'M2 12s4-6 10-6 10 6 10 6M4 4l16 16',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6',
  align: 'M4 3v18M8 6h12v4H8zM8 14h8v4H8z',
  bold: 'M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z',
  size: 'M3 8V6h12v2M9 6v12M14 13v-1h7v1M17.500 12v6',
  image: `M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4${circle(15, 9, 1.5)}`,
  note: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5',
  widget: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  group: 'M4 4h10v10H4zM10 10h10v10H10z',
  diagram: 'M8 3h8v5H8zM3 16h7v5H3zM14 16h7v5h-7zM12 8v4M6.500 16v-4h11v4',
  layout: 'M3 4h18v16H3zM3 9h18M9 9v11',
  table: 'M3 5h18v14H3zM3 10h18M9 5v14',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  route: 'M4 19V9a4 4 0 0 1 4-4h12M16 2l4 3-4 3',
  swap: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  dash: 'M3 12h4M10 12h4M17 12h4',
  label: 'M4 7h12l4 5-4 5H4z',
  bot: 'M5 9h14v10H5zM12 5v4M9 13v2M15 13v2M3 13v3M21 13v3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: Readonly<{ name: string; size?: number }>): ReactElement {
  const d = Object.hasOwn(PATHS, name) ? PATHS[name as IconName] : PATHS.widget;
  return (
    <svg className="wb-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
