// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Strip: a cell for each day or run, column by column, and a line that says what they add up to.
import type { HTMLAttributes, ReactElement } from 'react';
import type { Cell } from '../../../../../shared/src/overview/types';
import { ActionButton, toneClass, type RunAction } from './parts';

export function Strip({ cells, rowsPerColumn, caption, onAction }: Readonly<{ cells: readonly Cell[]; rowsPerColumn: number; caption: string; onAction: RunAction }>): ReactElement {
  // Where nothing opens it is one picture, which the line under it tells: a name for each day would be as many stops in reading it.
  const isPicture = !cells.some(({ open }) => open);
  const nameOf = (title: string): HTMLAttributes<HTMLSpanElement> => (isPicture ? { 'aria-hidden': true } : { role: 'img', 'aria-label': title });
  const style = { gridTemplateRows: `repeat(${rowsPerColumn}, 1fr)`, gridTemplateColumns: `repeat(${Math.ceil(cells.length / rowsPerColumn)}, minmax(0, 1fr))` };
  return (
    <>
      <div className={rowsPerColumn === 1 ? 'ov-w-strip is-single' : 'ov-w-strip'} style={style} {...(isPicture && { role: 'img', 'aria-label': caption })}>
        {cells.map(({ key, level, tone, title, open }) => {
          const className = `ov-w-cell is-level-${level}${toneClass(tone)}`;
          return open ? (
            <ActionButton key={key} className={className} action={open} label={title} title={title} onAction={onAction}>
              {null}
            </ActionButton>
          ) : (
            <span key={key} className={className} title={title} {...nameOf(title)} />
          );
        })}
      </div>
      <p className="ov-w-note" aria-hidden={isPicture || undefined}>
        {caption}
      </p>
    </>
  );
}
