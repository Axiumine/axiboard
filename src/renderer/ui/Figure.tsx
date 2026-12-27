// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A number in the lower part of an icon, drawn over it: on the
// sidebar's tabs (views/sidebar/TabFigures.tsx) and on a notification's icon.
// The stylesheet (.tab-figure) opens the icon behind the digits, as wide as
// they are: FIGURE_SIDE, on the icon's parent, is what is left of it at each side.
// A number wider than the icon is seen whole, out of it at both sides.
import type { ReactElement } from 'react';
import { FIGURE, figureShape } from '../../../shared/src/icon-figure';

export const FIGURE_SIDE = '--figure-side';

export function figureSide(text: string): string {
  return `${(figureShape(text).side * 100).toFixed(1)}%`;
}

export function Figure({ text }: Readonly<{ text: string }>): ReactElement {
  return (
    <svg className="tab-figure" viewBox={`0 0 ${FIGURE.box} ${FIGURE.box}`} aria-hidden="true">
      <text x={FIGURE.box / 2} y={FIGURE.baseline} fontSize={FIGURE.fontSize}>
        {text}
      </text>
    </svg>
  );
}
