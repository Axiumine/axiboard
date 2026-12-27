// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The icons of the toolbar of a page inside the app (WebPage.tsx).
import type { ReactNode } from 'react';

const svg = (s: number, body: ReactNode, strokeWidth = '2', join = true) => (
  <svg width={String(s)} height={String(s)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" {...(join ? { strokeLinejoin: 'round' } : {})}>
    {body}
  </svg>
);
export const WEB_ICONS = {
  back: (s = 14) => svg(s, <path d="m15 18-6-6 6-6" />, '2.2'),
  forward: (s = 14) => svg(s, <path d="m9 6 6 6-6 6" />, '2.2'),
  reload: (s = 14) =>
    svg(
      s,
      <>
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
      </>,
    ),
  stop: (s = 14) =>
    svg(
      s,
      <>
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </>,
      '2.2',
      false,
    ),
  link: (s = 14) =>
    svg(
      s,
      <>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </>,
    ),
  check: (s = 14) => svg(s, <path d="M20 6 9 17l-5-5" />, '2.4'),
  popOut: (s = 14) =>
    svg(
      s,
      <>
        <path d="M14 3h7v7" />
        <path d="M21 3l-9 9" />
        <path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
      </>,
    ),
  globe: (s = 14) =>
    svg(
      s,
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </>,
    ),
  close: (s = 14) =>
    svg(
      s,
      <>
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </>,
      '2.2',
      false,
    ),
};
