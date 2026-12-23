// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Figures: big numbers, each with its word under it, or beside it in a card of one line. The ones that fit; the last place
// says how many there are more.
import { useRef } from 'react';
import type { ReactElement } from 'react';
import type { Action, Figure } from '../../../../../shared/src/overview/types';
import { figuresIn, inlineFiguresIn, isInline, linesOfFigures } from '../fit';
import { useOfWidth } from '../use-area';
import { ActionButton, toneClass, type RunAction } from './parts';

const wordsOf = ({ value, label }: Figure): string => `${value} ${label}`;

function FigureItem({ figure, onAction }: Readonly<{ figure: Figure; onAction: RunAction }>): ReactElement {
  const { value, label, tone, hint, open } = figure;
  const inside = (
    <>
      <span className={`ov-w-value${value.length > LONG ? ' is-long' : ''}${toneClass(tone)}`}>{value}</span>
      <span className="ov-w-unit">{label}</span>
    </>
  );
  // In a narrow card the word, or a long value, can be cut.
  const all = [wordsOf(figure), hint].filter(Boolean).join('. ');
  if (open) return <ActionButton className="ov-w-figure ov-w-open" action={open} label={all} title={all} onAction={onAction}>{inside}</ActionButton>;
  return <span className="ov-w-figure" title={all}>{inside}{hint ? <span className="ov-w-hidden">{hint}</span> : null}</span>;
}

type MoreFiguresProps = Readonly<{ rest: readonly Figure[]; title: string; opens: Action | null; onAction: RunAction }>;

/** “+2 more”, in the place of a figure: it opens the tab of the widget, and its tooltip says which they are. */
function MoreFigures({ rest, title, opens, onAction }: MoreFiguresProps): ReactElement {
  const count = `+${rest.length}`;
  const which = rest.map(wordsOf).join('\n');
  const inside = <><span className="ov-w-value is-more">{count}</span><span className="ov-w-unit">more</span></>;
  if (opens) return <ActionButton className="ov-w-figure ov-w-open" action={opens} label={`${count} more: open ${title}`} title={which} onAction={onAction}>{inside}</ActionButton>;
  return <span className="ov-w-figure" title={which}>{inside}<span className="ov-w-hidden">{which}</span></span>;
}

/** A value longer than this is written smaller: it is cut only where that is not enough. */
const LONG = 7;

type FiguresProps = Readonly<{
  figures: readonly Figure[];
  /** Infinity where the card grows with them. */
  height: number;
  title: string;
  opens: Action | null;
  onAction: RunAction;
}>;

export function Figures({ figures, height, title, opens, onAction }: FiguresProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const inline = isInline(height);
  const columns = useOfWidth(box, Infinity, inline ? inlineFiguresIn : figuresIn);
  const places = columns * linesOfFigures(height);
  const shown = figures.length > places ? figures.slice(0, places - 1) : figures;
  const rest = figures.slice(shown.length);
  return (
    <div ref={box} className={inline ? 'ov-w-figures is-inline' : 'ov-w-figures'} style={{ gridTemplateColumns: `repeat(${Math.min(columns, figures.length)}, minmax(0, 1fr))` }}>
      {shown.map(figure => <FigureItem key={figure.key} figure={figure} onAction={onAction} />)}
      {rest.length ? <MoreFigures rest={rest} title={title} opens={opens} onAction={onAction} /> : null}
    </div>
  );
}
