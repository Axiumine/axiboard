// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// DrawingView.tsx — the card of a diagram or a layout: what its file holds, drawn to fit.
import type { ReactElement } from 'react';
import type { DrawingRead } from '../../../../../shared/src/workboard/widgets/requests';
import { Drawing } from './Drawing';
import type { WidgetViewProps } from './view';

export function DrawingView({ value, target }: Readonly<WidgetViewProps>): ReactElement | null {
  const read = value as DrawingRead;
  return 'elements' in read ? <Drawing elements={read.elements} label={target?.path ?? 'Drawing'} /> : null;
}
