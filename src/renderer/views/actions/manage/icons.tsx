// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The glyphs the management pages draw: PICONS (projects-view.js) and ACT_ICONS
// (project-actions-view.js), same drawings and attributes.
import * as React from 'react';

type P = { size?: number };

const stroked = (size: number, width: string, children: React.ReactNode, { join = true, hidden = false }: { join?: boolean; hidden?: boolean } = {}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin={join ? 'round' : undefined} aria-hidden={hidden ? 'true' : undefined}>
    {children}
  </svg>
);

export const SearchIcon = ({ size = 13 }: P) =>
  stroked(
    size,
    '2',
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>,
    { join: false },
  );

export const BranchIcon = ({ size = 12 }: P) =>
  stroked(
    size,
    '2',
    <>
      <path d="M6 3v12" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </>,
  );

export const TrashIcon = ({ size = 14 }: P) =>
  stroked(
    size,
    '2',
    <>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
    </>,
  );

export const DotsIcon = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
);

/** ACT_ICONS.globe: a page of GitHub, opened in the app. */
export const GlobeIcon = ({ size = 14 }: P) =>
  stroked(
    size,
    '2',
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
      <path d="M2 12h20" />
    </>,
    { hidden: true },
  );

type Bucket = 'success' | 'failure' | 'cancelled' | 'skipped' | 'neutral' | 'running' | 'queued' | 'waiting';

const BUCKET_ICONS: Record<Bucket, (size: number) => React.ReactElement> = {
  success: (s) =>
    stroked(
      s,
      '2',
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="m9 12 2 2 4-4" />
      </>,
      { hidden: true },
    ),
  failure: (s) =>
    stroked(
      s,
      '2',
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="m15 9-6 6" />
        <path d="m9 9 6 6" />
      </>,
      { hidden: true },
    ),
  cancelled: (s) =>
    stroked(
      s,
      '2',
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="m4.9 4.9 14.2 14.2" />
      </>,
      { hidden: true },
    ),
  skipped: (s) =>
    stroked(
      s,
      '2',
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="m4.9 4.9 14.2 14.2" />
      </>,
      { hidden: true },
    ),
  neutral: (s) =>
    stroked(
      s,
      '2',
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <path d="M8 12h8" />
      </>,
      { hidden: true },
    ),
  running: (s) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="act-spin">
      <path d="M21 12a9 9 0 1 1-6.22-8.56" />
    </svg>
  ),
  queued: (s) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" fill="currentColor" />
    </svg>
  ),
  waiting: (s) =>
    stroked(
      s,
      '2',
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M12 6v6l4 2" />
      </>,
      { hidden: true },
    ),
};

export interface StateInfo {
  bucket: string;
  label: string;
  a11y: string;
}

/** actStateIcon: a state's icon, coloured by its bucket, with its words for a screen reader. */
export function StateIcon({ state, size = 14 }: Readonly<{ state: StateInfo; size?: number }>): React.ReactElement {
  const icons: Partial<Record<string, (size: number) => React.ReactElement>> = BUCKET_ICONS;
  const icon = icons[state.bucket] || BUCKET_ICONS.queued;
  return (
    <span className={`act-state act-state--${state.bucket}`} title={state.label} role="img" aria-label={state.a11y || state.label}>
      {icon(size)}
    </span>
  );
}
