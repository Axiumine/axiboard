// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// view.ts — what the view of a widget is given.
import type { ComponentType } from 'react';
import type { ElementWith } from '../../../../../shared/src/workboard/types';
import type { WidgetData } from '../../../../../shared/src/workboard/widgets/widget';

export interface WidgetViewProps {
  element: ElementWith<'widget'>;
  data: WidgetData;
}
export type WidgetView = ComponentType<WidgetViewProps>;
