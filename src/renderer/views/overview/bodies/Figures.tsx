// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Figures: big numbers, each with its word under it.
import type { ReactElement } from 'react';
import type { Figure } from '../../../../../shared/src/overview/types';
import { HEIGHTS } from '../fit';
import { ActionButton, toneClass, type RunAction } from './parts';

function FigureItem({ figure, onAction }: Readonly<{ figure: Figure; onAction: RunAction }>): ReactElement {
  const { value, label, tone, hint, open } = figure;
  const inside = (
    <>
      <span className={`ov-w-value${value.length > LONG ? ' is-long' : ''}${toneClass(tone)}`}>{value}</span>
      <span className="ov-w-unit">{label}</span>
    </>
  );
  if (open) return <ActionButton className="ov-w-figure ov-w-open" action={open} label={[`${value} ${label}`, hint].filter(Boolean).join('. ')} {...(hint && { title: hint })} onAction={onAction}>{inside}</ActionButton>;
  return <span className="ov-w-figure" title={hint}>{inside}{hint ? <span className="ov-w-hidden">{hint}</span> : null}</span>;
}

/** The space under a line of figures, which the last one does without. */
const GAP = 8;
/** A value longer than this is written smaller: it is cut only where that is not enough. */
const LONG = 7;

/** As many in a line as fit; `lines` of them at most. */
export function FigureGrid({ figures, lines = 1, onAction }: Readonly<{ figures: readonly Figure[]; lines?: number; onAction: RunAction }>): ReactElement {
  return (
    <div className="ov-w-figures" style={{ maxHeight: lines * HEIGHTS.figures - GAP }}>
      {figures.map(figure => <FigureItem key={figure.key} figure={figure} onAction={onAction} />)}
    </div>
  );
}

export function Figures({ figures, height, onAction }: Readonly<{ figures: readonly Figure[]; height: number; onAction: RunAction }>): ReactElement {
  return <FigureGrid figures={figures} lines={Math.max(1, Math.floor((height + GAP) / HEIGHTS.figures))} onAction={onAction} />;
}
