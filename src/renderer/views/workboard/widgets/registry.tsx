// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// registry.tsx — what each widget shows on the board. A widget with no view of its own is a card with its name and what it
// says of itself (board/views/WidgetCard.tsx). The types ask for a line here for each widget of the shared registry.
import type { WidgetId } from '../../../../../shared/src/workboard/widgets/registry';
import { DrawingView } from './DrawingView';
import type { WidgetView } from './view';

export const WIDGET_VIEWS: Readonly<Record<WidgetId, WidgetView | null>> = { markdown: null, file: null, diagram: DrawingView, layout: DrawingView, table: null };
