// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bars: each with its text, one under the other as a list or side by side as columns, one or two for each label.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { barText, columnsWithText, hasWideTexts, percentOf } from '../../../../../shared/src/overview/content';
import type { Action, Bar } from '../../../../../shared/src/overview/types';
import { cardFit } from '../fit';
import { ActionButton, More, toneClass, type RunAction } from './parts';

function BarBox({ bar, className, onAction, children }: Readonly<{ bar: Bar; className: string; onAction: RunAction; children: ReactNode }>): ReactElement {
  const all = barText(bar);
  return bar.open ? (
    <ActionButton className={`${className} ov-w-open`} action={bar.open} label={all} title={all} onAction={onAction}>
      {children}
    </ActionButton>
  ) : (
    <span className={className} title={all}>
      {children}
    </span>
  );
}

function BarList({ bars, height, title, opens, onAction }: Omit<BarsProps, 'as' | 'series'>): ReactElement {
  const { count, more } = cardFit.fitRows(
    height,
    bars.map(() => cardFit.heights.bar),
  );
  return (
    <>
      <ul className="ov-w-bars">
        {bars.slice(0, count).map((bar) => (
          <li key={bar.key}>
            <BarBox bar={bar} className="ov-w-bar" onAction={onAction}>
              <span className="ov-w-text">{bar.label}</span>
              <span className={`ov-w-track${toneClass(bar.tone)}`} aria-hidden="true">
                <span style={{ width: percentOf(bar.share) }} />
              </span>
              <span className="ov-w-meta">{bar.text}</span>
            </BarBox>
          </li>
        ))}
      </ul>
      <More more={more} shown={count} isLeast={false} title={title} opens={opens} onAction={onAction} />
    </>
  );
}

function Column({ share, text, tone, hasText }: Readonly<Pick<Bar, 'share' | 'text' | 'tone'> & { hasText: boolean }>): ReactElement {
  return (
    <span className={`ov-w-fill${toneClass(tone)}`}>
      <span className={hasText ? 'ov-w-top' : 'ov-w-hidden'}>{text}</span>
      <span className="ov-w-body" style={{ height: percentOf(share) }} aria-hidden="true" />
    </span>
  );
}

/** Which column is which, where there are two for each label: a square of its colour, and its name. */
function Legend({ series }: Readonly<{ series: readonly [string, string] }>): ReactElement {
  return (
    <p className="ov-w-legend" aria-hidden="true">
      {series.map((name) => (
        <span key={name} className="ov-w-serie">
          {name}
        </span>
      ))}
    </p>
  );
}

/** The texts of the tallest column and of the last one are in sight, the others in the tooltip: there is no room for all. */
function Columns({ bars, series, height, onAction }: Pick<BarsProps, 'bars' | 'series' | 'height' | 'onAction'>): ReactElement {
  const withText = columnsWithText(bars);
  // The columns come first: in a low card their names are only in the tooltips.
  const legend = series && height - cardFit.heights.line >= cardFit.least ? series : null;
  const style: CSSProperties = { height: legend ? height - cardFit.heights.line : height };
  const className = ['ov-w-columns', series && 'is-double', hasWideTexts(bars) && 'has-wide'].filter(Boolean).join(' ');
  return (
    <>
      {legend ? <Legend series={legend} /> : null}
      <ul className={className} style={style}>
        {bars.map((bar, index) => (
          <li key={bar.key}>
            <BarBox bar={bar} className="ov-w-column" onAction={onAction}>
              <span className="ov-w-sides">
                <Column {...bar} hasText={withText.has(index)} />
                {bar.second ? <Column {...bar.second} hasText={withText.has(index)} /> : null}
              </span>
              <span className="ov-w-unit">{bar.label}</span>
            </BarBox>
          </li>
        ))}
      </ul>
    </>
  );
}

type BarsProps = Readonly<{
  bars: readonly Bar[];
  as: 'list' | 'columns';
  series: readonly [string, string] | undefined;
  height: number;
  title: string;
  opens: Action | null;
  onAction: RunAction;
}>;

export function Bars({ as, series, ...props }: BarsProps): ReactElement {
  return as === 'list' ? <BarList {...props} /> : <Columns {...props} series={series} />;
}
