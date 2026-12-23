// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// registry.ts — the widgets that can be drawn, and the view of each.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { WidgetId } from './catalog';
import type { WidgetView } from './types';
import type { WidgetDef, WidgetInput } from './widget';

/** Partial until every widget of the catalogue has its definition. */
const WIDGETS: Partial<Record<WidgetId, WidgetDef>> = {};

/** The view of a widget. It never throws: a widget that fails shows an error, and the others are not touched. */
function viewOf(id: WidgetId, input: WidgetInput): WidgetView {
  const widget = WIDGETS[id];
  if (!widget) return { state: 'error', text: 'This widget is not available.' };
  try {
    return widget.view(input);
  } catch {
    return { state: 'error', text: 'Could not show this widget.' };
  }
}

export { WIDGETS, viewOf };
