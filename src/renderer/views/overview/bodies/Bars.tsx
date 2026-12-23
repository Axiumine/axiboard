// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bars: each with its text, one under the other as a list or side by side as columns.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Action, Bar } from '../../../../../shared/src/overview/types';
import { fitRows, HEIGHTS } from '../fit';
import { ActionButton, More, toneClass, type RunAction } from './parts';

const partOf = (share: number): string => `${Math.round(Math.min(1, Math.max(0, share || 0)) * 100)}%`;

function BarBox({ bar, className, onAction, children }: Readonly<{ bar: Bar; className: string; onAction: RunAction; children: ReactNode }>): ReactElement {
  const all = `${bar.label}: ${bar.text}`;
  return bar.open
    ? <ActionButton className={`${className} ov-w-open`} action={bar.open} label={all} title={all} onAction={onAction}>{children}</ActionButton>
    : <span className={className} title={all}>{children}</span>;
}

function BarList({ bars, height, title, opens, onAction }: Omit<BarsProps, 'as'>): ReactElement {
  const { count, more } = fitRows(height, bars.map(() => HEIGHTS.bar));
  return (
    <>
      <ul className="ov-w-bars">
        {bars.slice(0, count).map(bar => (
          <li key={bar.key}>
            <BarBox bar={bar} className="ov-w-bar" onAction={onAction}>
              <span className="ov-w-text">{bar.label}</span>
              <span className={`ov-w-track${toneClass(bar.tone)}`} aria-hidden="true"><span style={{ width: partOf(bar.share) }} /></span>
              <span className="ov-w-meta">{bar.text}</span>
            </BarBox>
          </li>
        ))}
      </ul>
      <More more={more} shown={count} isLeast={false} title={title} opens={opens} onAction={onAction} />
    </>
  );
}

/** The texts of the tallest column and of the last one are in sight, the others in the tooltip: there is no room for all. */
function Columns({ bars, height, onAction }: Pick<BarsProps, 'bars' | 'height' | 'onAction'>): ReactElement {
  const tallest = Math.max(...bars.map(({ share }) => share));
  const first = bars.findIndex(({ share }) => share === tallest);
  const style: CSSProperties = { height };
  return (
    <ul className="ov-w-columns" style={style}>
      {bars.map((bar, index) => (
        <li key={bar.key}>
          <BarBox bar={bar} className="ov-w-column" onAction={onAction}>
            <span className={`ov-w-fill${toneClass(bar.tone)}`}>
              {index === first || index === bars.length - 1 ? <span className="ov-w-top">{bar.text}</span> : <span className="ov-w-hidden">{bar.text}</span>}
              <span className="ov-w-body" style={{ height: partOf(bar.share) }} aria-hidden="true" />
            </span>
            <span className="ov-w-unit">{bar.label}</span>
          </BarBox>
        </li>
      ))}
    </ul>
  );
}

type BarsProps = Readonly<{ bars: readonly Bar[]; as: 'list' | 'columns'; height: number; title: string; opens: Action | null; onAction: RunAction }>;

export function Bars({ as, ...props }: BarsProps): ReactElement {
  return as === 'list' ? <BarList {...props} /> : <Columns {...props} />;
}
