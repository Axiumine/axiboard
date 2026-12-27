// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Figures: big numbers, each with its word under it, or beside it in a card of one line. The ones that fit (shared/src/
// overview/figures.ts); the last place says how many there are more.
import { useRef } from 'react';
import type { ReactElement } from 'react';
import { lengthOf, moreFigure, placeFigures, placeItems, widthOfFigure, wordsOf } from '../../../../../shared/src/overview/figures';
import type { Action, Figure } from '../../../../../shared/src/overview/types';
import { showContextMenu } from '../../../ui/context-menu';
import { cardFit, FIGURES_GAP, figureLookFor } from '../fit';
import { useOfWidth } from '../use-area';
import { ActionButton, isSecondPress, toneClass, type RunAction } from './parts';

const LENGTHS = { short: '', long: ' is-long', longest: ' is-longest' };

/** All that a figure says: in a narrow card its word, or a long value, can be cut. */
const allOf = (figure: Figure): string => [wordsOf(figure), figure.hint].filter(Boolean).join('. ');

function FigureItem({ figure, onAction }: Readonly<{ figure: Figure; onAction: RunAction }>): ReactElement {
  const { value, label, tone, hint, open } = figure;
  const inside = (
    <>
      <span className={`ov-w-value${LENGTHS[lengthOf(figure)]}${toneClass(tone)}`}>{value}</span>
      <span className="ov-w-unit">{label}</span>
    </>
  );
  const all = allOf(figure);
  if (open)
    return (
      <ActionButton className="ov-w-figure ov-w-open" action={open} label={all} title={all} onAction={onAction}>
        {inside}
      </ActionButton>
    );
  return (
    <span className="ov-w-figure" title={all}>
      {inside}
      {hint ? <span className="ov-w-hidden">{hint}</span> : null}
    </span>
  );
}

/** The figures without a place, in a menu: each does what it does in the card. */
function showRest(rest: readonly Figure[], anchor: HTMLElement, onAction: RunAction): void {
  showContextMenu(
    rest.map((figure) => {
      const { open } = figure;
      return { label: wordsOf(figure), ...(open ? { onClick: () => onAction(open, { anchor, confirm: undefined }) } : { disabled: true }) };
    }),
    { anchor },
  );
}

type MoreFiguresProps = Readonly<{ rest: readonly Figure[]; title: string; opens: Action | null; onAction: RunAction }>;

/** “+2 more”, in the place of a figure: it opens the tab of the widget, or a menu where it has none, and its tooltip says which they are. */
function MoreFigures({ rest, title, opens, onAction }: MoreFiguresProps): ReactElement {
  const { value, label } = moreFigure(rest);
  const which = rest.map(allOf).join('\n');
  const inside = (
    <>
      <span className="ov-w-value is-more">{value}</span>
      <span className="ov-w-unit">{label}</span>
    </>
  );
  if (opens)
    return (
      <ActionButton className="ov-w-figure ov-w-open" action={opens} label={`${value} more: open ${title}`} title={which} onAction={onAction}>
        {inside}
      </ActionButton>
    );
  return (
    <button
      type="button"
      className="ov-w-figure ov-w-open"
      aria-haspopup="menu"
      aria-label={`${value} more: ${rest.map(wordsOf).join(', ')}`}
      title={which}
      onClick={(event) => {
        if (!isSecondPress(event)) showRest(rest, event.currentTarget, onAction);
      }}
    >
      {inside}
    </button>
  );
}

/** A figure, and under it the first of what it counts, by name. */
function Listed({ figure, lines, onAction }: Readonly<{ figure: Figure; lines: number; onAction: RunAction }>): ReactElement {
  return (
    <div className="ov-w-listed">
      <FigureItem figure={figure} onAction={onAction} />
      {figure.items?.length ? (
        <ul>
          {figure.items.slice(0, lines).map(({ key, text, open }) => (
            <li key={key}>
              <ActionButton className="ov-w-item" action={open} title={text} onAction={onAction}>
                {text}
              </ActionButton>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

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
  const width = useOfWidth(box, Infinity, Math.floor);
  const isInline = cardFit.isInline(height);
  const look = figureLookFor(width, isInline);
  const room = { width, gap: FIGURES_GAP, widthOf: (figure: Figure) => widthOfFigure(figure, look) };
  const listed = placeItems(cardFit, figures, { ...room, height });
  if (listed) {
    return (
      <div ref={box} className="ov-w-figures has-items" style={{ gridTemplateColumns: `repeat(${listed.columns}, minmax(0, 1fr))` }}>
        {figures.map((figure) => (
          <Listed key={figure.key} figure={figure} lines={listed.lines} onAction={onAction} />
        ))}
      </div>
    );
  }
  const { shown, rest, columns } = placeFigures(figures, { ...room, lines: cardFit.linesOfFigures(height) });
  return (
    <div ref={box} className={isInline ? 'ov-w-figures is-inline' : 'ov-w-figures'} style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, auto))` }}>
      {shown.map((figure) => (
        <FigureItem key={figure.key} figure={figure} onAction={onAction} />
      ))}
      {rest.length ? <MoreFigures rest={rest} title={title} opens={opens} onAction={onAction} /> : null}
    </div>
  );
}
